import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ScanJobData, ScanQueue, ScanWorker } from './types'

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

    async function drain(handler: (data: ScanJobData) => Promise<void> = async () => {}) {
      const ran: string[] = []
      const result = await queue.drainScanQueue(async (data) => {
        ran.push(data.scanLogId)
        await handler(data)
      })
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

      expect(await drain()).toEqual({ result: { processed: 2, failed: 0, drained: true }, ran: ['log-1', 'log-3'] })
      expect(await drain()).toEqual({ result: { processed: 0, failed: 0, drained: true }, ran: [] })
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

      expect(result).toEqual({ processed: 1, failed: 1, drained: true })
    })
  })
}
