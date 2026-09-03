import { describe, it, expect } from 'vitest'
import { InMemoryScanQueue } from './in-memory-scan-queue'

const job = (integrationId: string, scanLogId: string) => ({
  scanLogId,
  integrationId,
  organizationId: 'org-1',
  trigger: 'manual' as const,
})

describe('InMemoryScanQueue', () => {
  it('start 前の投入はエラーになる', async () => {
    const queue = new InMemoryScanQueue()
    await expect(queue.enqueueScan(job('int-1', 'log-1'))).rejects.toThrow('not started')
  })

  it('同一インテグレーションのキュー待ちは重複投入しない', async () => {
    const queue = new InMemoryScanQueue()
    await queue.start()

    expect(await queue.enqueueScan(job('int-1', 'log-1'))).toEqual({ enqueued: true })
    expect(await queue.enqueueScan(job('int-1', 'log-2'))).toEqual({ enqueued: false })
    expect(await queue.enqueueScan(job('int-2', 'log-3'))).toEqual({ enqueued: true })
    expect(queue.pendingJobs.map((j) => j.scanLogId)).toEqual(['log-1', 'log-3'])
  })

  it('drainScanQueue は渡したハンドラで全ジョブを処理する', async () => {
    const queue = new InMemoryScanQueue()
    await queue.start()
    const processed: string[] = []
    await queue.enqueueScan(job('int-1', 'log-1'))
    await queue.enqueueScan(job('int-2', 'log-2'))

    const result = await queue.drainScanQueue(async (data) => {
      processed.push(data.scanLogId)
    })

    expect(processed).toEqual(['log-1', 'log-2'])
    expect(result).toEqual({ processed: 2, failed: 0, drained: true })
    expect(queue.pendingJobs).toHaveLength(0)
    // 処理後は同じインテグレーションに再投入できる
    expect(await queue.enqueueScan(job('int-1', 'log-3'))).toEqual({ enqueued: true })
  })

  it('drainScanQueue はハンドラの失敗を failed に集計する', async () => {
    const queue = new InMemoryScanQueue()
    await queue.start()
    await queue.enqueueScan(job('int-1', 'log-1'))
    await queue.enqueueScan(job('int-2', 'log-2'))

    const result = await queue.drainScanQueue(async (data) => {
      if (data.integrationId === 'int-1') throw new Error('boom')
    })

    expect(result).toEqual({ processed: 1, failed: 1, drained: true })
    expect(queue.pendingJobs).toHaveLength(0)
  })
})
