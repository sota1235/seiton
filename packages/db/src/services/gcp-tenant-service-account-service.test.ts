import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const tenantFindFirst = vi.fn()
  const integrationsFindFirst = vi.fn()

  const insertReturning = vi.fn()
  // 引数の型を明示しないと vi.fn の calls が空タプルに推論され、mock.calls[0] を参照できない
  const onConflictDoUpdate = vi.fn((_config: { set: Record<string, unknown> }) => ({
    returning: insertReturning,
  }))
  const insertValues = vi.fn(() => ({ onConflictDoUpdate }))
  const insert = vi.fn(() => ({ values: insertValues }))

  const updateWhere = vi.fn().mockResolvedValue(undefined)
  const updateSet = vi.fn((_values: Record<string, unknown>) => ({ where: updateWhere }))
  const update = vi.fn(() => ({ set: updateSet }))

  return {
    tenantFindFirst,
    integrationsFindFirst,
    insert,
    insertValues,
    onConflictDoUpdate,
    insertReturning,
    update,
    updateSet,
    updateWhere,
  }
})

vi.mock('../index', () => ({
  db: {
    query: {
      gcpTenantServiceAccounts: { findFirst: mocks.tenantFindFirst },
      integrations: { findFirst: mocks.integrationsFindFirst },
    },
    insert: mocks.insert,
    update: mocks.update,
  },
}))
vi.mock('../schema/gcp-tenant-service-accounts', () => ({
  gcpTenantServiceAccounts: {
    id: 'id',
    organizationId: 'organizationId',
    email: 'email',
  },
}))
vi.mock('../schema/integrations', () => ({
  integrations: { id: 'id', organizationId: 'organizationId', type: 'type' },
}))

const ROW = {
  id: 'sa-1',
  organizationId: 'org-1',
  agentsProjectId: 'seiton-agents-staging',
  accountId: 'tenant-org1',
  email: 'tenant-org1@seiton-agents-staging.iam.gserviceaccount.com',
  status: 'active',
  disabledAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.insertReturning.mockResolvedValue([ROW])
})

describe('findTenantServiceAccount', () => {
  it('未発行の組織では null を返す', async () => {
    mocks.tenantFindFirst.mockResolvedValue(undefined)
    const { findTenantServiceAccount } = await import('./gcp-tenant-service-account-service')

    expect(await findTenantServiceAccount('org-1')).toBeNull()
  })

  it('発行済みなら行を返す', async () => {
    mocks.tenantFindFirst.mockResolvedValue(ROW)
    const { findTenantServiceAccount } = await import('./gcp-tenant-service-account-service')

    expect(await findTenantServiceAccount('org-1')).toEqual(ROW)
  })
})

describe('recordTenantServiceAccount', () => {
  it('組織 ID の衝突時は active に戻して更新する（再接続の経路）', async () => {
    const { recordTenantServiceAccount } = await import('./gcp-tenant-service-account-service')

    const result = await recordTenantServiceAccount({
      organizationId: 'org-1',
      agentsProjectId: 'seiton-agents-staging',
      accountId: 'tenant-org1',
      email: ROW.email,
    })

    expect(result).toEqual(ROW)
    const conflictArg = mocks.onConflictDoUpdate.mock.calls[0]?.[0]
    expect(conflictArg?.set['status']).toBe('active')
    expect(conflictArg?.set['disabledAt']).toBeNull()
  })

  it('INSERT が行を返さない場合は例外にする', async () => {
    mocks.insertReturning.mockResolvedValue([])
    const { recordTenantServiceAccount } = await import('./gcp-tenant-service-account-service')

    await expect(
      recordTenantServiceAccount({
        organizationId: 'org-1',
        agentsProjectId: 'p',
        accountId: 'a',
        email: 'e',
      }),
    ).rejects.toThrow('テナント SA の記録に失敗しました')
  })
})

describe('markTenantServiceAccountDisabled', () => {
  it('status を disabled にして無効化日時を記録する', async () => {
    const { markTenantServiceAccountDisabled } = await import('./gcp-tenant-service-account-service')

    await markTenantServiceAccountDisabled('org-1')

    const setArg = mocks.updateSet.mock.calls[0]?.[0]
    expect(setArg?.['status']).toBe('disabled')
    expect(setArg?.['disabledAt']).toBeInstanceOf(Date)
  })
})

describe('hasOtherGCPIntegrations', () => {
  it('対象以外の GCP 接続が残っていれば true', async () => {
    mocks.integrationsFindFirst.mockResolvedValue({ id: 'other' })
    const { hasOtherGCPIntegrations } = await import('./gcp-tenant-service-account-service')

    expect(await hasOtherGCPIntegrations('org-1', 'int-1')).toBe(true)
  })

  it('残っていなければ false', async () => {
    mocks.integrationsFindFirst.mockResolvedValue(undefined)
    const { hasOtherGCPIntegrations } = await import('./gcp-tenant-service-account-service')

    expect(await hasOtherGCPIntegrations('org-1', 'int-1')).toBe(false)
  })
})

describe('isTenantServiceAccountOwnedBy', () => {
  it('組織に払い出した SA と一致すれば true', async () => {
    mocks.tenantFindFirst.mockResolvedValue(ROW)
    const { isTenantServiceAccountOwnedBy } = await import('./gcp-tenant-service-account-service')

    expect(await isTenantServiceAccountOwnedBy('org-1', ROW.email)).toBe(true)
  })

  it('他テナントの SA メールなら false（confused deputy 対策）', async () => {
    mocks.tenantFindFirst.mockResolvedValue(ROW)
    const { isTenantServiceAccountOwnedBy } = await import('./gcp-tenant-service-account-service')

    expect(
      await isTenantServiceAccountOwnedBy(
        'org-1',
        'tenant-other@seiton-agents-staging.iam.gserviceaccount.com',
      ),
    ).toBe(false)
  })

  it('大文字混じりで投入されたレコードも正規化して比較する', async () => {
    mocks.tenantFindFirst.mockResolvedValue(ROW)
    const { isTenantServiceAccountOwnedBy } = await import('./gcp-tenant-service-account-service')

    expect(await isTenantServiceAccountOwnedBy('org-1', ROW.email.toUpperCase())).toBe(true)
  })

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['数値', 123],
    ['SA メールの形式でない文字列', 'not-an-email'],
  ])('不正な値（%s）は TypeError にせず false を返す', async (_label, input) => {
    mocks.tenantFindFirst.mockResolvedValue(ROW)
    const { isTenantServiceAccountOwnedBy } = await import('./gcp-tenant-service-account-service')

    expect(await isTenantServiceAccountOwnedBy('org-1', input)).toBe(false)
  })

  it('SA が未発行の組織なら false', async () => {
    mocks.tenantFindFirst.mockResolvedValue(undefined)
    const { isTenantServiceAccountOwnedBy } = await import('./gcp-tenant-service-account-service')

    expect(await isTenantServiceAccountOwnedBy('org-1', ROW.email)).toBe(false)
  })

  it('無効化済み（disabled）の SA は一致しても false（失効した SA でスキャンさせない）', async () => {
    mocks.tenantFindFirst.mockResolvedValue({ ...ROW, status: 'disabled' })
    const { isTenantServiceAccountOwnedBy } = await import('./gcp-tenant-service-account-service')

    expect(await isTenantServiceAccountOwnedBy('org-1', ROW.email)).toBe(false)
  })
})
