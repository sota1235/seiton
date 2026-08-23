import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findActiveScanLog: vi.fn(),
  createQueuedScanLogInTx: vi.fn(),
  transaction: vi.fn(),
  tx: { kind: 'tx' },
}))

vi.mock('@seiton/db', () => ({
  db: { transaction: mocks.transaction },
  findActiveScanLog: mocks.findActiveScanLog,
  createQueuedScanLogInTx: mocks.createQueuedScanLogInTx,
}))

import { requestScan } from './request-scan'
import { InMemoryScanQueue } from './in-memory-scan-queue'

const input = {
  integrationId: 'int-1',
  organizationId: 'org-1',
  trigger: 'manual' as const,
}

async function createStartedQueue() {
  const queue = new InMemoryScanQueue()
  await queue.start()
  return queue
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.findActiveScanLog.mockResolvedValue(undefined)
  mocks.createQueuedScanLogInTx.mockResolvedValue(undefined)
  mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(mocks.tx))
})

describe('requestScan', () => {
  it('進行中のログがなければ scan_logs 作成とジョブ投入を行い queued を返す', async () => {
    const queue = await createStartedQueue()

    const result = await requestScan(queue, input)

    expect(result.status).toBe('queued')
    if (result.status !== 'queued') throw new Error('unreachable')
    expect(mocks.createQueuedScanLogInTx).toHaveBeenCalledWith(mocks.tx, {
      id: result.scanLogId,
      integrationId: 'int-1',
      organizationId: 'org-1',
      trigger: 'manual',
      triggeredBy: null,
    })
    expect(queue.enqueuedJobs).toEqual([
      {
        scanLogId: result.scanLogId,
        integrationId: 'int-1',
        organizationId: 'org-1',
        trigger: 'manual',
      },
    ])
  })

  it('進行中のログがあれば投入せず already_active を返す', async () => {
    mocks.findActiveScanLog.mockResolvedValue({ id: 'log-1', status: 'running', createdAt: new Date() })
    const queue = await createStartedQueue()

    const result = await requestScan(queue, input)

    expect(result).toEqual({ status: 'already_active', scanLogId: 'log-1' })
    expect(mocks.transaction).not.toHaveBeenCalled()
    expect(queue.enqueuedJobs).toHaveLength(0)
  })

  it('キュー側の重複検知に掛かったらロールバックして already_active を返す', async () => {
    const queue = await createStartedQueue()
    // 事前に同一インテグレーションのジョブを積んでおき、singletonKey 相当の重複にする
    await queue.enqueueScan({ ...input, scanLogId: 'log-existing' })
    mocks.findActiveScanLog
      .mockResolvedValueOnce(undefined) // 初回チェックはすり抜ける（同時リクエストを模擬）
      .mockResolvedValueOnce({ id: 'log-existing', status: 'queued', createdAt: new Date() })

    const result = await requestScan(queue, input)

    expect(result).toEqual({ status: 'already_active', scanLogId: 'log-existing' })
    // 重複分は投入されていない
    expect(queue.enqueuedJobs).toHaveLength(1)
  })

  it('トランザクション内の失敗はそのまま伝播させる', async () => {
    const queue = await createStartedQueue()
    mocks.createQueuedScanLogInTx.mockRejectedValue(new Error('insert failed'))

    await expect(requestScan(queue, input)).rejects.toThrow('insert failed')
  })
})
