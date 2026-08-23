import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  // select チェーンが await されるたびに先頭から消費される結果キュー
  selectResults: [] as unknown[][],
  insertValuesMock: vi.fn().mockResolvedValue(undefined),
  insertMock: vi.fn(),
  // update(...).set(...) に渡された引数の記録（markScanLogFailed の検証用）
  updateSetArgs: [] as unknown[],
  updateReturning: vi.fn(),
  deleteReturning: vi.fn(),
}))

vi.mock('../index', () => {
  const makeSelectChain = () => {
    const chain: Record<string, unknown> = {}
    for (const method of ['from', 'leftJoin', 'where', 'orderBy', 'limit']) {
      chain[method] = vi.fn(() => chain)
    }
    // Drizzle のクエリビルダは thenable。await でキューの先頭を返す
    chain['then'] = (resolve: (rows: unknown[]) => unknown) =>
      resolve(mocks.selectResults.shift() ?? [])
    return chain
  }

  mocks.insertMock.mockImplementation(() => ({ values: mocks.insertValuesMock }))

  return {
    db: {
      select: vi.fn(() => makeSelectChain()),
      selectDistinctOn: vi.fn(() => makeSelectChain()),
      insert: mocks.insertMock,
      update: vi.fn(() => ({
        set: vi.fn((arg: unknown) => {
          mocks.updateSetArgs.push(arg)
          return {
            where: vi.fn(() => ({ returning: mocks.updateReturning })),
          }
        }),
      })),
      delete: vi.fn(() => ({
        where: vi.fn(() => ({ returning: mocks.deleteReturning })),
      })),
    },
  }
})

import {
  listScanLogs,
  getScanLogDetail,
  getLatestScanLogs,
  insertScanLogEntries,
  recoverStaleRunningScanLogs,
  cleanupOldScanLogs,
  findActiveScanLog,
  createQueuedScanLogInTx,
  markScanLogFailed,
  listScanTargets,
} from './scan-log-service'
import type { DbTransaction } from './scan-log-service'

function makeSummaryRow(id: string, startedAt: Date) {
  return {
    id,
    status: 'success',
    trigger: 'manual',
    triggeredBy: 'user-1',
    triggeredByName: 'Alice',
    locationsFound: 1,
    locationsNew: 0,
    locationsUpdated: 1,
    locationsDeleted: 0,
    errorMessage: null,
    startedAt,
    finishedAt: startedAt,
  }
}

describe('listScanLogs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.selectResults = []
  })

  it('limit 件を返し、次ページがある場合は最後の行のカーソルを返す', async () => {
    const rows = [
      makeSummaryRow('log-3', new Date('2026-08-22T03:00:00Z')),
      makeSummaryRow('log-2', new Date('2026-08-22T02:00:00Z')),
      makeSummaryRow('log-1', new Date('2026-08-22T01:00:00Z')),
    ]
    mocks.selectResults.push(rows)

    const result = await listScanLogs({
      organizationId: 'org-1',
      integrationId: 'int-1',
      limit: 2,
    })

    expect(result.items.map((i) => i.id)).toEqual(['log-3', 'log-2'])
    expect(result.nextCursor).toEqual({
      startedAt: new Date('2026-08-22T02:00:00Z'),
      id: 'log-2',
    })
  })

  it('残りが limit 件以下の場合 nextCursor は null', async () => {
    mocks.selectResults.push([
      makeSummaryRow('log-1', new Date('2026-08-22T01:00:00Z')),
    ])

    const result = await listScanLogs({
      organizationId: 'org-1',
      integrationId: 'int-1',
      limit: 2,
    })

    expect(result.items).toHaveLength(1)
    expect(result.nextCursor).toBeNull()
  })

  it('履歴が 0 件の場合は空配列を返す', async () => {
    mocks.selectResults.push([])

    const result = await listScanLogs({
      organizationId: 'org-1',
      integrationId: 'int-1',
      limit: 20,
    })

    expect(result.items).toEqual([])
    expect(result.nextCursor).toBeNull()
  })
})

describe('getScanLogDetail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.selectResults = []
  })

  it('サマリと entries をマージして返す', async () => {
    const summary = makeSummaryRow('log-1', new Date('2026-08-22T01:00:00Z'))
    const entries = [
      { sequence: 1, level: 'info', message: 'scan started', context: null, createdAt: new Date() },
      { sequence: 2, level: 'warn', message: 'project x failed', context: { projectId: 'x' }, createdAt: new Date() },
    ]
    mocks.selectResults.push([summary], entries)

    const result = await getScanLogDetail({
      organizationId: 'org-1',
      integrationId: 'int-1',
      scanLogId: 'log-1',
    })

    expect(result?.id).toBe('log-1')
    expect(result?.entries).toHaveLength(2)
    expect(result?.entries[1]?.level).toBe('warn')
  })

  it('存在しない場合は null を返す', async () => {
    mocks.selectResults.push([])

    const result = await getScanLogDetail({
      organizationId: 'org-1',
      integrationId: 'int-1',
      scanLogId: 'unknown',
    })

    expect(result).toBeNull()
  })
})

describe('getLatestScanLogs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.selectResults = []
  })

  it('インテグレーション ID をキーにした Map で返す', async () => {
    mocks.selectResults.push([
      { integrationId: 'int-1', status: 'failed', startedAt: new Date('2026-08-22T02:00:00Z') },
      { integrationId: 'int-2', status: 'success', startedAt: new Date('2026-08-22T01:00:00Z') },
    ])

    const result = await getLatestScanLogs('org-1', ['int-1', 'int-2', 'int-3'])

    expect(result.get('int-1')?.status).toBe('failed')
    expect(result.get('int-2')?.status).toBe('success')
    expect(result.has('int-3')).toBe(false)
  })

  it('対象が空の場合はクエリを実行せず空 Map を返す', async () => {
    const result = await getLatestScanLogs('org-1', [])

    expect(result.size).toBe(0)
    expect(mocks.selectResults).toHaveLength(0)
  })
})

describe('insertScanLogEntries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.selectResults = []
  })

  it('entries を id 付きで一括 INSERT する', async () => {
    await insertScanLogEntries({
      scanLogId: 'log-1',
      organizationId: 'org-1',
      entries: [
        { sequence: 1, level: 'warn', message: 'something failed', context: { projectId: 'x' } },
      ],
    })

    expect(mocks.insertValuesMock).toHaveBeenCalledWith([
      expect.objectContaining({
        id: expect.any(String),
        organizationId: 'org-1',
        scanLogId: 'log-1',
        sequence: 1,
        level: 'warn',
        message: 'something failed',
        context: { projectId: 'x' },
      }),
    ])
  })

  it('message は 2000 文字に切り詰める', async () => {
    await insertScanLogEntries({
      scanLogId: 'log-1',
      organizationId: 'org-1',
      entries: [{ sequence: 1, level: 'error', message: 'a'.repeat(3000) }],
    })

    const values = mocks.insertValuesMock.mock.calls[0]?.[0] as { message: string }[]
    expect(values[0]?.message).toHaveLength(2000)
  })

  it('entries が空の場合は INSERT しない', async () => {
    await insertScanLogEntries({
      scanLogId: 'log-1',
      organizationId: 'org-1',
      entries: [],
    })

    expect(mocks.insertValuesMock).not.toHaveBeenCalled()
  })

  it('tx が渡された場合は tx 経由で INSERT する', async () => {
    const txValues = vi.fn().mockResolvedValue(undefined)
    const tx = { insert: vi.fn(() => ({ values: txValues })) }

    await insertScanLogEntries(
      {
        scanLogId: 'log-1',
        organizationId: 'org-1',
        entries: [{ sequence: 1, level: 'info', message: 'via tx' }],
      },
      tx as never,
    )

    expect(txValues).toHaveBeenCalled()
    expect(mocks.insertValuesMock).not.toHaveBeenCalled()
  })
})

describe('recoverStaleRunningScanLogs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('回収した行数を返す', async () => {
    mocks.updateReturning.mockResolvedValue([{ id: 'log-1' }, { id: 'log-2' }])

    const count = await recoverStaleRunningScanLogs({
      organizationId: 'org-1',
      integrationId: 'int-1',
    })

    expect(count).toBe(2)
  })
})

describe('cleanupOldScanLogs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('削除した行数を返す', async () => {
    mocks.deleteReturning.mockResolvedValue([{ id: 'log-old' }])

    const count = await cleanupOldScanLogs({
      organizationId: 'org-1',
      integrationId: 'int-1',
    })

    expect(count).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// スキャンの非同期実行（ジョブキュー）向け（docs/spec-scan-async-execution.md）
// ---------------------------------------------------------------------------

describe('findActiveScanLog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.selectResults = []
  })

  it('進行中のログを返す', async () => {
    const log = { id: 'log-1', status: 'running', createdAt: new Date() }
    mocks.selectResults.push([log])

    const result = await findActiveScanLog('int-1', 'org-1', 100)

    expect(result).toEqual(log)
  })

  it('該当がなければ undefined を返す', async () => {
    mocks.selectResults.push([])

    const result = await findActiveScanLog('int-1', 'org-1', 100)

    expect(result).toBeUndefined()
  })
})

describe('createQueuedScanLogInTx', () => {
  it('渡されたトランザクションで queued のログを INSERT する', async () => {
    const values = vi.fn().mockResolvedValue(undefined)
    const tx = { insert: vi.fn().mockReturnValue({ values }) } as unknown as DbTransaction

    await createQueuedScanLogInTx(tx, {
      id: 'log-1',
      integrationId: 'int-1',
      organizationId: 'org-1',
      trigger: 'manual',
      triggeredBy: 'user-1',
    })

    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'log-1',
        organizationId: 'org-1',
        integrationId: 'int-1',
        status: 'queued',
        trigger: 'manual',
        triggeredBy: 'user-1',
      }),
    )
  })

  it('scheduled 実行では triggeredBy を null で記録する', async () => {
    const values = vi.fn().mockResolvedValue(undefined)
    const tx = { insert: vi.fn().mockReturnValue({ values }) } as unknown as DbTransaction

    await createQueuedScanLogInTx(tx, {
      id: 'log-2',
      integrationId: 'int-1',
      organizationId: 'org-1',
      trigger: 'scheduled',
    })

    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'scheduled', triggeredBy: null }),
    )
  })
})

describe('markScanLogFailed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.updateSetArgs = []
  })

  it('failed に更新し、エラーメッセージをカラム上限に切り詰める', async () => {
    await markScanLogFailed('log-1', 'x'.repeat(3000))

    const setArg = mocks.updateSetArgs[0] as { status: string; errorMessage: string }
    expect(setArg.status).toBe('failed')
    expect(setArg.errorMessage).toHaveLength(2000)
  })
})

describe('listScanTargets', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.selectResults = []
  })

  it('全インテグレーションの ID と組織 ID を返す', async () => {
    const rows = [
      { integrationId: 'int-1', organizationId: 'org-1' },
      { integrationId: 'int-2', organizationId: 'org-2' },
    ]
    mocks.selectResults.push(rows)

    const result = await listScanTargets()

    expect(result).toEqual(rows)
  })
})
