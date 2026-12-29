import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  listScanTargets: vi.fn(),
  requestScan: vi.fn(),
  runScan: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  listScanTargets: mocks.listScanTargets,
}))

vi.mock('@seiton/queue', () => ({
  requestScan: mocks.requestScan,
}))

vi.mock('./index', () => ({
  runScan: mocks.runScan,
}))

import { handleScanJob, enqueueDailyScans } from './worker-handlers'
import type { ScanQueue } from '@seiton/queue'

const queue = { enqueueScan: vi.fn() } as unknown as ScanQueue

beforeEach(() => {
  vi.clearAllMocks()
})

describe('handleScanJob', () => {
  it('ペイロードの scanLogId と、時間上限で打ち切りを伝える signal を引き継いで runScan を実行する', async () => {
    mocks.runScan.mockResolvedValue(undefined)
    const { signal } = new AbortController()

    await handleScanJob(
      {
        scanLogId: 'log-1',
        integrationId: 'int-1',
        organizationId: 'org-1',
        trigger: 'manual',
      },
      { signal },
    )

    expect(mocks.runScan).toHaveBeenCalledWith('int-1', 'org-1', { scanLogId: 'log-1', signal })
  })

  it('runScan の失敗はリトライさせるため再スローする', async () => {
    mocks.runScan.mockRejectedValue(new Error('scan failed'))

    await expect(
      handleScanJob(
        {
          scanLogId: 'log-1',
          integrationId: 'int-1',
          organizationId: 'org-1',
          trigger: 'scheduled',
        },
        { signal: new AbortController().signal },
      ),
    ).rejects.toThrow('scan failed')
  })
})

describe('enqueueDailyScans', () => {
  it('全インテグレーションを scheduled トリガーで投入する', async () => {
    mocks.listScanTargets.mockResolvedValue([
      { integrationId: 'int-1', organizationId: 'org-1' },
      { integrationId: 'int-2', organizationId: 'org-2' },
    ])
    mocks.requestScan.mockResolvedValue({ status: 'queued', scanLogId: 'log-x' })

    await enqueueDailyScans(queue)

    expect(mocks.requestScan).toHaveBeenCalledTimes(2)
    expect(mocks.requestScan).toHaveBeenCalledWith(queue, {
      integrationId: 'int-1',
      organizationId: 'org-1',
      trigger: 'scheduled',
    })
    expect(mocks.requestScan).toHaveBeenCalledWith(queue, {
      integrationId: 'int-2',
      organizationId: 'org-2',
      trigger: 'scheduled',
    })
  })

  it('1 件の投入失敗があっても残りのインテグレーションを処理する', async () => {
    mocks.listScanTargets.mockResolvedValue([
      { integrationId: 'int-1', organizationId: 'org-1' },
      { integrationId: 'int-2', organizationId: 'org-2' },
    ])
    mocks.requestScan
      .mockRejectedValueOnce(new Error('enqueue failed'))
      .mockResolvedValueOnce({ status: 'queued', scanLogId: 'log-2' })

    await expect(enqueueDailyScans(queue)).resolves.toBeUndefined()

    expect(mocks.requestScan).toHaveBeenCalledTimes(2)
  })
})
