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

  it('processAll は登録済みハンドラで全ジョブを処理する', async () => {
    const queue = new InMemoryScanQueue()
    await queue.start()
    const processed: string[] = []
    await queue.onScanJob(async (data) => {
      processed.push(data.scanLogId)
    })
    await queue.enqueueScan(job('int-1', 'log-1'))
    await queue.enqueueScan(job('int-2', 'log-2'))

    await queue.processAll()

    expect(processed).toEqual(['log-1', 'log-2'])
    expect(queue.pendingJobs).toHaveLength(0)
    // 処理後は同じインテグレーションに再投入できる
    expect(await queue.enqueueScan(job('int-1', 'log-3'))).toEqual({ enqueued: true })
  })

  it('fireScheduledScanTick は登録済みハンドラを発火する', async () => {
    const queue = new InMemoryScanQueue()
    await queue.start()
    let fired = 0
    await queue.onScheduledScanTick(async () => {
      fired += 1
    })

    await queue.fireScheduledScanTick()

    expect(fired).toBe(1)
  })
})
