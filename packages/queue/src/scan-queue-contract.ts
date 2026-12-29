import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ScanJobTimeoutError } from './run-job-with-timeout'
import { SCAN_JOB_BATCH_SIZE } from './types'
import type { DrainOptions, ScanJobContext, ScanJobData, ScanQueue, ScanWorker } from './types'

export const scanJob = (integrationId: string, scanLogId: string): ScanJobData => ({
  scanLogId,
  integrationId,
  organizationId: 'org-1',
  trigger: 'manual',
})

/**
 * ScanQueue / ScanWorker の実装がどれも守る振る舞い。テスト用のフェイクと pg-boss の両方に当て、
 * フェイクを使う単体テストが本番と違う前提で通るのを防ぐ（docs/specs/spec-scan-async-execution.md §2.3）
 */
export function describeScanQueueContract(name: string, createQueue: () => ScanQueue & ScanWorker): void {
  describe(`${name}（ScanQueue の契約）`, () => {
    let queue: ScanQueue & ScanWorker

    beforeEach(async () => {
      queue = createQueue()
      await queue.start()
    })

    afterEach(async () => {
      await queue.stop()
    })

    async function drain(
      handler: (data: ScanJobData, context: ScanJobContext) => Promise<void> = async () => {},
      options?: DrainOptions,
    ) {
      const ran: string[] = []
      const result = await queue.drainScanQueue(async (data, context) => {
        ran.push(data.scanLogId)
        await handler(data, context)
      }, options)
      return { result, ran: ran.sort() }
    }

    it('start 前の投入と処理はエラーになる', async () => {
      const notStarted = createQueue()

      await expect(notStarted.enqueueScan(scanJob('int-1', 'log-1'))).rejects.toThrow('not started')
      await expect(notStarted.drainScanQueue(async () => {})).rejects.toThrow('not started')
    })

    it('同じインテグレーションのキュー待ちは 1 件だけで、空になるまで処理する', async () => {
      expect(await queue.enqueueScan(scanJob('int-1', 'log-1'))).toEqual({ enqueued: true })
      expect(await queue.enqueueScan(scanJob('int-1', 'log-2'))).toEqual({ enqueued: false })
      expect(await queue.enqueueScan(scanJob('int-2', 'log-3'))).toEqual({ enqueued: true })

      expect(await drain()).toEqual({
        result: { processed: 2, failed: 0, timedOut: 0, drained: true },
        ran: ['log-1', 'log-3'],
      })
      expect(await drain()).toEqual({ result: { processed: 0, failed: 0, timedOut: 0, drained: true }, ran: [] })
      expect(await queue.enqueueScan(scanJob('int-1', 'log-4'))).toEqual({ enqueued: true })
    })

    it('処理中に投入されたジョブも、同じ呼び出しで処理する', async () => {
      await queue.enqueueScan(scanJob('int-1', 'log-1'))

      const { ran } = await drain(async ({ scanLogId }) => {
        if (scanLogId === 'log-1') await queue.enqueueScan(scanJob('int-1', 'log-2'))
      })

      expect(ran).toEqual(['log-1', 'log-2'])
    })

    it('失敗したジョブを数え、ほかのジョブの処理を続ける', async () => {
      await queue.enqueueScan(scanJob('int-1', 'log-1'))
      await queue.enqueueScan(scanJob('int-2', 'log-2'))

      const { result } = await drain(async ({ integrationId }) => {
        if (integrationId === 'int-1') throw new Error('boom')
      })

      expect(result).toEqual({ processed: 1, failed: 1, timedOut: 0, drained: true })
    })

    it('時間の上限を超えたジョブは、打ち切りを伝えて失敗にし、まだ取り出していないジョブを残して返す', async () => {
      // 1 度に取り出す件数より 1 件多く投入し、最後の 1 件が残ることを確かめる
      const last = `log-${SCAN_JOB_BATCH_SIZE + 1}`
      for (let n = 1; n <= SCAN_JOB_BATCH_SIZE + 1; n++) await queue.enqueueScan(scanJob(`int-${n}`, `log-${n}`))
      const reasons: unknown[] = []

      const first = await drain(
        ({ scanLogId }, { signal }) =>
          scanLogId === 'log-1'
            ? new Promise((_resolve, reject) => {
                signal.addEventListener('abort', () => {
                  reasons.push(signal.reason)
                  reject(signal.reason)
                })
              })
            : Promise.resolve(),
        { jobTimeoutMillis: 50 },
      )

      expect(first.result).toMatchObject({ timedOut: 1, drained: false })
      // 打ち切ったジョブは、失敗の件数にも入る
      expect(first.result.failed).toBe(1)
      expect(reasons).toEqual([expect.any(ScanJobTimeoutError)])
      expect(first.ran).not.toContain(last)

      // 残したジョブは、次の呼び出しで処理する
      const second = await drain()
      expect(second.ran).toContain(last)
      expect(second.result).toMatchObject({ timedOut: 0, drained: true })
    })

    it('時間内に終わったジョブには、打ち切りを伝えない', async () => {
      await queue.enqueueScan(scanJob('int-1', 'log-1'))
      const signals: AbortSignal[] = []

      await drain(async (_data, { signal }) => void signals.push(signal), { jobTimeoutMillis: 60_000 })

      expect(signals.map(({ aborted }) => aborted)).toEqual([false])
    })
  })
}
