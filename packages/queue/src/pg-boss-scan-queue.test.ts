import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// pg-boss 本体（DB 接続）はモックし、ドレインのジョブ制御だけを検証する
const boss = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
  on: vi.fn(),
  getQueue: vi.fn(),
  createQueue: vi.fn(),
  send: vi.fn(),
  fetch: vi.fn(),
  complete: vi.fn(),
  fail: vi.fn(),
}))

vi.mock('pg-boss', () => ({
  // クラスモックのため通常の function コンストラクタを使う（CLAUDE.md のモック指針）
  PgBoss: function PgBoss() {
    return boss
  },
  fromDrizzle: vi.fn(),
}))

import { PgBossScanQueue } from './pg-boss-scan-queue'
import { JOB_ABORT_GRACE_MILLIS } from './run-job-with-timeout'
import type { ScanJobData } from './types'

const jobData = (integrationId: string): ScanJobData => ({
  scanLogId: `log-${integrationId}`,
  integrationId,
  organizationId: 'org-1',
  trigger: 'scheduled',
})

const job = (integrationId: string) => ({ id: `job-${integrationId}`, data: jobData(integrationId) })

async function startedQueue(): Promise<PgBossScanQueue> {
  const queue = new PgBossScanQueue({ connectionString: 'postgresql://unused', role: 'worker' })
  await queue.start()
  return queue
}

beforeEach(() => {
  vi.resetAllMocks()
  boss.start.mockResolvedValue(undefined)
  boss.getQueue.mockResolvedValue({ name: 'scan' })
  boss.complete.mockResolvedValue(undefined)
  boss.fail.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('PgBossScanQueue.drainScanQueue', () => {
  it('start 前はエラーになる', async () => {
    const queue = new PgBossScanQueue({ connectionString: 'postgresql://unused' })

    await expect(queue.drainScanQueue(async () => {})).rejects.toThrow('not started')
  })

  it('キューが空になるまで処理し、成功は complete・失敗は fail にする', async () => {
    const queue = await startedQueue()
    boss.fetch
      .mockResolvedValueOnce([job('int-1'), job('int-2')])
      .mockResolvedValueOnce([job('int-3')])
      .mockResolvedValueOnce([])

    const result = await queue.drainScanQueue(async (data) => {
      if (data.integrationId === 'int-2') throw new Error('scan failed')
    })

    expect(result).toEqual({ processed: 2, failed: 1, timedOut: 0, drained: true })
    expect(boss.complete).toHaveBeenCalledWith('scan', 'job-int-1')
    expect(boss.complete).toHaveBeenCalledWith('scan', 'job-int-3')
    expect(boss.fail).toHaveBeenCalledWith('scan', 'job-int-2', { message: 'scan failed' })
  })

  it('ハンドラに中断用の signal を渡す', async () => {
    const queue = await startedQueue()
    boss.fetch.mockResolvedValueOnce([job('int-1')]).mockResolvedValueOnce([])
    const handler = vi.fn(async () => {})

    await queue.drainScanQueue(handler)

    expect(handler).toHaveBeenCalledWith(jobData('int-1'), { signal: expect.any(AbortSignal) })
  })

  it('maxMillis を過ぎていたら次のジョブを取得せず drained=false で返す', async () => {
    const queue = await startedQueue()

    const result = await queue.drainScanQueue(async () => {}, { maxMillis: 0 })

    expect(result).toEqual({ processed: 0, failed: 0, timedOut: 0, drained: false })
    expect(boss.fetch).not.toHaveBeenCalled()
  })

  it('応答しないジョブは時間上限で fail にして打ち切り、ドレインを終わらせる', async () => {
    vi.useFakeTimers()
    const queue = await startedQueue()
    boss.fetch.mockResolvedValueOnce([job('hung'), job('quick')]).mockResolvedValueOnce([])
    let hungSignal: AbortSignal | undefined

    const draining = queue.drainScanQueue(
      (data, { signal }) => {
        if (data.integrationId === 'quick') return Promise.resolve()
        hungSignal = signal
        // 外部 API が応答しないまま決着しないスキャン
        return new Promise<void>(() => {})
      },
      { jobTimeoutMillis: 60_000 },
    )

    // 終わったジョブは、応答しないジョブを待たずにその場で complete する
    await vi.advanceTimersByTimeAsync(0)
    expect(boss.complete).toHaveBeenCalledWith('scan', 'job-quick')
    expect(boss.fail).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(60_000 + JOB_ABORT_GRACE_MILLIS)
    const result = await draining

    expect(hungSignal?.aborted).toBe(true)
    expect(boss.fail).toHaveBeenCalledWith('scan', 'job-hung', {
      message: '制限時間（1 分）を超えたため打ち切りました',
    })
    // 打ち切ったスキャンの処理が残っている可能性があるため、続きは取得しない
    expect(result).toEqual({ processed: 1, failed: 1, timedOut: 1, drained: false })
    expect(boss.fetch).toHaveBeenCalledTimes(1)
  })

  it('時間上限を省略した場合も、既定の上限で必ず打ち切る', async () => {
    vi.useFakeTimers()
    const queue = await startedQueue()
    boss.fetch.mockResolvedValueOnce([job('hung')])
    const settled = vi.fn()

    void queue.drainScanQueue(() => new Promise<void>(() => {})).then(settled)

    // キュー側の expire（30 分）より前に worker 自身が打ち切る
    await vi.advanceTimersByTimeAsync(25 * 60 * 1000 + JOB_ABORT_GRACE_MILLIS - 1)
    expect(settled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toHaveBeenCalledWith({ processed: 0, failed: 1, timedOut: 1, drained: false })
  })

  it('打ち切ったジョブの fail 記録に失敗しても、打ち切った件数は返す（worker の再起動が必要なため）', async () => {
    vi.useFakeTimers()
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
    const queue = await startedQueue()
    boss.fetch.mockResolvedValueOnce([job('hung')])
    boss.fail.mockRejectedValueOnce(new Error('database is down'))

    const draining = queue.drainScanQueue(() => new Promise<void>(() => {}), {
      jobTimeoutMillis: 1000,
    })
    await vi.advanceTimersByTimeAsync(1000 + JOB_ABORT_GRACE_MILLIS)

    await expect(draining).resolves.toEqual({ processed: 0, failed: 1, timedOut: 1, drained: false })
    expect(errorLog).toHaveBeenCalled()
    errorLog.mockRestore()
  })

  it('complete の書き込みに失敗した場合は、バッチの全ジョブの決着を待ってから呼び出し元へ伝える', async () => {
    const queue = await startedQueue()
    boss.fetch.mockResolvedValueOnce([job('int-1'), job('int-2')])
    boss.complete.mockRejectedValueOnce(new Error('database is down'))
    const finished: string[] = []

    const draining = queue.drainScanQueue(async (data) => {
      if (data.integrationId === 'int-2') {
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      finished.push(data.integrationId)
    })

    await expect(draining).rejects.toThrow('database is down')
    // ドレインから戻った後にハンドラが動き続けていないこと
    expect(finished).toEqual(['int-1', 'int-2'])
  })
})
