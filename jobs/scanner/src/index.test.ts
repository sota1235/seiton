import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@seiton/db', () => {
  const txWhereMock = vi.fn().mockResolvedValue(undefined)
  const txSetMock = vi.fn(() => ({ where: txWhereMock }))
  const txUpdateMock = vi.fn(() => ({ set: txSetMock }))

  const mockTx = {
    update: txUpdateMock,
    _mocks: { txUpdateMock, txSetMock, txWhereMock },
  }

  return {
    db: {
      query: {
        integrations: { findFirst: vi.fn() },
      },
      insert: vi.fn(() => ({ values: vi.fn().mockResolvedValue(undefined) })),
      transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
      _mockTx: mockTx,
    },
    integrations: {},
    scanLogs: {},
  }
})

vi.mock('./github', () => ({
  scanGitHubIntegration: vi.fn(),
}))

import { db } from '@seiton/db'
import { scanGitHubIntegration } from './github'
import { runScan } from './index'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMock = any

function getIntegrationsMock() {
  return vi.mocked((db as unknown as AnyMock).query.integrations.findFirst)
}

describe('runScan', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // db.insert は scanLogs の初期 INSERT に使われる
    ;(db as unknown as AnyMock).insert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) })
    // transaction はデフォルトで tx を渡してコールバックを実行
    const tx = (db as unknown as AnyMock)._mockTx
    ;(db as unknown as AnyMock).transaction.mockImplementation(
      async (cb: (tx: unknown) => Promise<unknown>) => cb(tx),
    )
  })

  it('スキャン開始時に scan_logs へ running ステータスで INSERT する', async () => {
    getIntegrationsMock().mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 0,
      created: 0,
      updated: 0,
      deleted: 0,
    })

    await runScan('int-1', 'org-1')

    expect((db as unknown as AnyMock).insert).toHaveBeenCalledTimes(1)
    const valuesCall = (db as unknown as AnyMock).insert.mock.results[0]?.value.values
    expect(valuesCall).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'running', integrationId: 'int-1' }),
    )
  })

  it('GitHub インテグレーションの場合 scanGitHubIntegration を呼び出す', async () => {
    getIntegrationsMock().mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 3,
      created: 1,
      updated: 2,
      deleted: 0,
    })

    await runScan('int-1', 'org-1')

    expect(scanGitHubIntegration).toHaveBeenCalledWith('int-1', 'org-1')
  })

  it('スキャン成功後に scan_logs を success ステータスで更新する', async () => {
    getIntegrationsMock().mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 5,
      created: 2,
      updated: 3,
      deleted: 0,
    })

    await runScan('int-1', 'org-1')

    const tx = (db as unknown as AnyMock)._mockTx
    const setCall = tx._mocks.txSetMock.mock.calls[0][0]
    expect(setCall).toMatchObject({
      status: 'success',
      locationsFound: 5,
      locationsNew: 2,
      locationsUpdated: 3,
      locationsDeleted: 0,
    })
  })

  it('インテグレーションが存在しない場合 scan_logs を failed で更新してエラーを再スローする', async () => {
    getIntegrationsMock().mockResolvedValueOnce(undefined)

    await expect(runScan('unknown', 'org-1')).rejects.toThrow('not found')

    const tx = (db as unknown as AnyMock)._mockTx
    const setCall = tx._mocks.txSetMock.mock.calls[0][0]
    expect(setCall).toMatchObject({
      status: 'failed',
      errorMessage: expect.stringContaining('not found'),
    })
  })

  it('未対応のインテグレーションタイプはエラーを再スローする', async () => {
    getIntegrationsMock().mockResolvedValueOnce({
      id: 'int-1',
      type: 'gcp',
      organizationId: 'org-1',
    })

    await expect(runScan('int-1', 'org-1')).rejects.toThrow('Unsupported integration type')

    const tx = (db as unknown as AnyMock)._mockTx
    const setCall = tx._mocks.txSetMock.mock.calls[0][0]
    expect(setCall.status).toBe('failed')
  })

  it('スキャン失敗時に integrations.errorCount をインクリメントする', async () => {
    getIntegrationsMock().mockResolvedValueOnce(undefined)

    await expect(runScan('unknown', 'org-1')).rejects.toThrow()

    const tx = (db as unknown as AnyMock)._mockTx
    // 2 回目の update 呼び出しが integrations.errorCount の更新
    expect(tx._mocks.txUpdateMock).toHaveBeenCalledTimes(2)
  })
})
