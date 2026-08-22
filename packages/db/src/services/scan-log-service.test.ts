import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  selectLimit: vi.fn(),
  selectWhere: vi.fn(),
  selectFrom: vi.fn(),
  select: vi.fn(),
  updateWhere: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
}))

vi.mock('../index', () => ({
  db: {
    select: mocks.select,
    update: mocks.update,
  },
}))

import {
  findActiveScanLog,
  createQueuedScanLogInTx,
  markScanLogFailed,
  listScanTargets,
} from './scan-log-service'
import type { DbTransaction } from './scan-log-service'

function mockSelectChain(rows: unknown[]) {
  mocks.selectLimit.mockResolvedValue(rows)
  mocks.selectWhere.mockReturnValue({ limit: mocks.selectLimit })
  mocks.selectFrom.mockReturnValue({ where: mocks.selectWhere })
  mocks.select.mockReturnValue({ from: mocks.selectFrom })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('findActiveScanLog', () => {
  it('進行中のログを返す', async () => {
    const log = { id: 'log-1', status: 'running', createdAt: new Date() }
    mockSelectChain([log])

    const result = await findActiveScanLog('int-1', 'org-1', 100)

    expect(result).toEqual(log)
  })

  it('該当がなければ undefined を返す', async () => {
    mockSelectChain([])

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
    })

    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'log-1',
        organizationId: 'org-1',
        integrationId: 'int-1',
        status: 'queued',
      }),
    )
  })
})

describe('markScanLogFailed', () => {
  it('failed に更新し、エラーメッセージをカラム上限に切り詰める', async () => {
    mocks.updateWhere.mockResolvedValue(undefined)
    mocks.updateSet.mockReturnValue({ where: mocks.updateWhere })
    mocks.update.mockReturnValue({ set: mocks.updateSet })

    await markScanLogFailed('log-1', 'x'.repeat(3000))

    const setArg = mocks.updateSet.mock.calls[0]?.[0] as { status: string; errorMessage: string }
    expect(setArg.status).toBe('failed')
    expect(setArg.errorMessage).toHaveLength(2000)
  })
})

describe('listScanTargets', () => {
  it('全インテグレーションの ID と組織 ID を返す', async () => {
    const rows = [
      { integrationId: 'int-1', organizationId: 'org-1' },
      { integrationId: 'int-2', organizationId: 'org-2' },
    ]
    mocks.selectFrom.mockResolvedValue(rows)
    mocks.select.mockReturnValue({ from: mocks.selectFrom })

    const result = await listScanTargets()

    expect(result).toEqual(rows)
  })
})
