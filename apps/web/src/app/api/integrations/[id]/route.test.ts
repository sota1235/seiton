import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => {
  class IntegrationServiceError extends Error {
    constructor(message: string, public readonly code: 'NOT_FOUND') {
      super(message)
      this.name = 'IntegrationServiceError'
    }
  }
  return {
    auth: vi.fn(),
    endIssueLinksForIntegrationInTx: vi.fn(),
    readGitHubIssuesCredential: vi.fn(),
    verifyIssueIntegration: vi.fn(),
    dbTransaction: vi.fn(),
    userFindFirst: vi.fn(),
    deleteCredential: vi.fn(),
    renameIntegration: vi.fn(),
    updateIntegrationConfig: vi.fn(),
    integrationFindFirst: vi.fn(),
    releaseManagedInventoryInTx: vi.fn(),
    hasOtherGCPIntegrations: vi.fn(),
    findActiveScanLog: vi.fn(),
    disableTenantServiceAccount: vi.fn(),
    IntegrationServiceError,
  }
})

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    transaction: mocks.dbTransaction,
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
      integrations: { findFirst: mocks.integrationFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  integrations: { id: 'id', organizationId: 'organizationId' },
  identityLocations: { id: 'id', integrationId: 'integrationId' },
  identityCredentials: { id: 'id' },
  nhiLinks: { locationId: 'locationId', credentialId: 'credentialId' },
  scanLogs: { integrationId: 'integrationId' },
  locationAdmins: { locationId: 'locationId' },
  credentialAdmins: { credentialId: 'credentialId' },
  noteCredentials: { credentialId: 'credentialId' },
  renameIntegration: mocks.renameIntegration,
  updateIntegrationConfig: mocks.updateIntegrationConfig,
  releaseManagedInventoryInTx: mocks.releaseManagedInventoryInTx,
  hasOtherGCPIntegrations: mocks.hasOtherGCPIntegrations,
  findActiveScanLog: mocks.findActiveScanLog,
  IntegrationServiceError: mocks.IntegrationServiceError,
  IssueLinkError: class extends Error {},
  endIssueLinksForIntegrationInTx: mocks.endIssueLinksForIntegrationInTx,
}))
vi.mock('@seiton/credentials-db/reader', () => ({ readGitHubIssuesCredential: mocks.readGitHubIssuesCredential }))
vi.mock('@/lib/issue-integration', () => ({ verifyIssueIntegration: mocks.verifyIssueIntegration }))
vi.mock('@seiton/queue', () => ({ SCAN_ACTIVE_WINDOW_MINUTES: 30 }))
vi.mock('@/lib/gcp-tenant-provisioning', () => ({
  disableTenantServiceAccount: mocks.disableTenantServiceAccount,
}))
vi.mock('drizzle-orm', () => ({
  isNull: vi.fn(),
  and: (...args: unknown[]) => args,
  eq: (a: unknown, b: unknown) => [a, b],
  inArray: (a: unknown, b: unknown) => [a, b],
  isNotNull: (a: unknown) => [a],
  notInArray: (a: unknown, b: unknown) => [a, b],
}))
vi.mock('@seiton/credentials-db', () => ({
  deleteCredential: mocks.deleteCredential,
}))

import { DELETE, PATCH } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-2', organizationId: 'org-1', role: 'member' } }

function makeRequest(url: string): NextRequest {
  const req = new Request(url, { method: 'DELETE' }) as unknown as NextRequest
  Object.defineProperty(req, 'nextUrl', { value: new URL(url), writable: false })
  return req
}

const mockCtx = { params: Promise.resolve({ id: 'int-1' }) }

function makeTxMock(
  locationIds: string[] = [],
  credentialIds: string[] = [],
  integrationType = 'github',
) {
  const returning = vi.fn().mockResolvedValue([{ id: 'int-1', type: integrationType }])
  const tx = {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn()
          .mockResolvedValueOnce(locationIds.map((id) => ({ id })))         // identity_locations select
          .mockResolvedValueOnce(credentialIds.map((id) => ({ credentialId: id }))) // nhi_links select
          .mockResolvedValueOnce([])                                         // source_integration_id で同期中の Credential
          // 削除対象の絞り込み（スキャナ作成の Credential / 他インテグレーションの
          // 管理 Credential / 他 Location へのリンク）
          .mockResolvedValueOnce(credentialIds.map((id) => ({ id })))       // scanner 作成分
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([]),
      }),
    }),
    delete: vi.fn().mockReturnValue({ where: vi.fn() }),
    // データ保持の切断は integrations 行を disconnected に更新する
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) }),
    }),
  }
  // integrations delete returns with .returning()
  tx.delete.mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) })
  return { tx, returning }
}

describe('DELETE /api/integrations/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.deleteCredential.mockResolvedValue(undefined)
    mocks.hasOtherGCPIntegrations.mockResolvedValue(false)
    mocks.findActiveScanLog.mockResolvedValue(undefined)
    mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1' })
    mocks.disableTenantServiceAccount.mockResolvedValue(true)
  })

  it.each(['', '?deleteAssociatedData=true'])(
    '自組織にない接続は 404 を返し、何も変更しない（%s）',
    async (query) => {
      mocks.integrationFindFirst.mockResolvedValue(undefined)

      const res = await DELETE(
        makeRequest(`http://localhost/api/integrations/int-1${query}`),
        mockCtx,
      )

      expect(res.status).toBe(404)
      expect(mocks.integrationFindFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: [['id', 'int-1'], ['organizationId', 'org-1']] }),
      )
      expect(mocks.dbTransaction).not.toHaveBeenCalled()
      expect(mocks.deleteCredential).not.toHaveBeenCalled()
      expect(mocks.disableTenantServiceAccount).not.toHaveBeenCalled()
    },
  )

  it('スキャンの実行中（queued / running のログがある）は 409 で切断を拒否し、何も変更しない', async () => {
    mocks.findActiveScanLog.mockResolvedValue({ id: 'log-1', status: 'running', createdAt: new Date() })

    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)

    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.error).toContain('スキャンの実行中は切断できません')
    expect(mocks.findActiveScanLog).toHaveBeenCalledWith('int-1', 'org-1', 30)
    expect(mocks.dbTransaction).not.toHaveBeenCalled()
    expect(mocks.deleteCredential).not.toHaveBeenCalled()
  })

  it('admin は���ンテグレーショ��を削除できる', async () => {
    const { tx } = makeTxMock()
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)
    expect(res.status).toBe(204)
  })

  it('deleteAssociatedData=true の場合、関連 credential も���除される', async () => {
    const { tx } = makeTxMock(['loc-1'], ['cred-1'])
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    const res = await DELETE(
      makeRequest('http://localhost/api/integrations/int-1?deleteAssociatedData=true'),
      mockCtx,
    )
    expect(res.status).toBe(204)
    // credential_admins, note_credentials, nhi_links(credential 側), location_admins,
    // nhi_links(location 側), identity_credentials, identity_locations, scan_logs, integrations = 9 delete calls
    expect(tx.delete).toHaveBeenCalledTimes(9)
    // セルフインベントリの管理レコードも削除される
    expect(mocks.releaseManagedInventoryInTx).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ integrationId: 'int-1', deleteCredential: true }),
    )
  })

  it('deleteAssociatedData=true でも他インテグレーションの管理 credential は削除しない', async () => {
    const returning = vi.fn().mockResolvedValue([{ id: 'int-1' }])
    const tx = {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn()
            .mockResolvedValueOnce([{ id: 'loc-1' }])                 // identity_locations
            .mockResolvedValueOnce([{ credentialId: 'cred-managed' }]) // nhi_links
            .mockResolvedValueOnce([])                                 // source_integration_id で同期中
            .mockResolvedValueOnce([{ id: 'cred-managed' }])          // scanner 作成分
            .mockResolvedValueOnce([{ id: 'cred-managed' }])          // 他所有の管理 credential
            .mockResolvedValueOnce([]),                                // 他 Location へのリンク
        }),
      }),
      delete: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) }),
      update: vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) }),
      }),
    }
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    const res = await DELETE(
      makeRequest('http://localhost/api/integrations/int-1?deleteAssociatedData=true'),
      mockCtx,
    )
    expect(res.status).toBe(204)
    // 管理 credential が除外されるため credential 系の削除は走らない:
    // location_admins, nhi_links(location 側), identity_locations, scan_logs, integrations = 5
    expect(tx.delete).toHaveBeenCalledTimes(5)
  })

  it('deleteAssociatedData=true でも手動登録の credential は削除しない（スキャナ作成分のみ削除）', async () => {
    const returning = vi.fn().mockResolvedValue([{ id: 'int-1' }])
    const tx = {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn()
            .mockResolvedValueOnce([{ id: 'loc-1' }])                 // identity_locations
            .mockResolvedValueOnce([{ credentialId: 'cred-manual' }]) // nhi_links
            .mockResolvedValueOnce([])                                 // source_integration_id で同期中
            .mockResolvedValueOnce([])                                 // scanner 作成分（該当なし = 手動登録）
            .mockResolvedValueOnce([])                                 // 他所有の管理 credential
            .mockResolvedValueOnce([]),                                // 他 Location へのリンク
        }),
      }),
      delete: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) }),
      update: vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) }),
      }),
    }
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    const res = await DELETE(
      makeRequest('http://localhost/api/integrations/int-1?deleteAssociatedData=true'),
      mockCtx,
    )
    expect(res.status).toBe(204)
    // 手動登録の credential が除外されるため credential 系の削除は走らない:
    // location_admins, nhi_links(location 側), identity_locations, scan_logs, integrations = 5
    expect(tx.delete).toHaveBeenCalledTimes(5)
  })

  it('deleteAssociatedData なしの場合、Location / Credential / スキャン履歴を残して disconnected にする', async () => {
    const { tx } = makeTxMock(['loc-1'], [])
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)
    expect(res.status).toBe(204)
    // 何も削除しない（spec-inventory-lifecycle.md §8: 検出データと接続履歴を保持する）
    expect(tx.delete).not.toHaveBeenCalled()
    // integrations 行は soft delete（disconnected へ更新）
    expect(tx.update).toHaveBeenCalledTimes(1)
    // セルフインベントリは Location のみ解消し Credential は通常化して残す
    expect(mocks.releaseManagedInventoryInTx).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ integrationId: 'int-1', deleteCredential: false }),
    )
  })

  it('member はインテグ��ーションを削除で��ない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)
    expect(res.status).toBe(403)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)
    expect(res.status).toBe(401)
  })
})

function makePatchRequest(body: unknown): NextRequest {
  const url = 'http://localhost/api/integrations/int-1'
  const req = new Request(url, {
    method: 'PATCH',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  }) as unknown as NextRequest
  Object.defineProperty(req, 'nextUrl', { value: new URL(url), writable: false })
  return req
}

describe('PATCH /api/integrations/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.renameIntegration.mockResolvedValue({
      id: 'int-1',
      displayName: '新しい名前',
      type: 'github',
      status: 'active',
      updatedAt: new Date('2026-08-14T00:00:00Z'),
    })
  })

  it('AWS は接続設定（config）を変更できる', async () => {
    mocks.integrationFindFirst.mockResolvedValue({ type: 'aws' })
    mocks.updateIntegrationConfig.mockResolvedValue({
      id: 'int-1',
      displayName: 'AWS',
      type: 'aws',
      status: 'active',
      updatedAt: new Date('2026-08-14T00:00:00Z'),
    })

    const res = await PATCH(
      makePatchRequest({
        config: { roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner', regions: ['ap-northeast-1'] },
      }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    expect(mocks.updateIntegrationConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: 'int-1',
        config: { roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner', regions: ['ap-northeast-1'] },
      }),
    )
    expect(mocks.renameIntegration).not.toHaveBeenCalled()
  })

  it('AWS 以外のインテグレーションは config を変更できない（400）', async () => {
    mocks.integrationFindFirst.mockResolvedValue({ type: 'github' })

    const res = await PATCH(
      makePatchRequest({
        config: { roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner', regions: ['ap-northeast-1'] },
      }),
      mockCtx,
    )

    expect(res.status).toBe(400)
    expect(mocks.updateIntegrationConfig).not.toHaveBeenCalled()
  })

  it.each(['gcp', 'aws', 'onepassword'])('%s は、ラベルのキーだけを変更できる', async (type) => {
    mocks.integrationFindFirst.mockResolvedValue({ type })
    mocks.updateIntegrationConfig.mockResolvedValue({ id: 'int-1', type })

    const res = await PATCH(makePatchRequest({ config: { teamLabelKey: ' team ', adminLabelKey: '' } }), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.updateIntegrationConfig).toHaveBeenCalledWith(
      expect.objectContaining({ config: { teamLabelKey: 'team', adminLabelKey: null } }),
    )
  })

  it.each([
    { type: 'github', config: { teamLabelKey: 'team', adminLabelKey: 'owner' } },
    { type: 'gcp', config: { teamLabelKey: 'a'.repeat(129), adminLabelKey: '' } },
    { type: 'gcp', config: { teamLabelKey: 'team', adminLabelKey: '', projectId: 'other' } },
  ])('ラベルの設定が不正なら 400 を返し保存しない: $type', async ({ type, config }) => {
    mocks.integrationFindFirst.mockResolvedValue({ type })

    const res = await PATCH(makePatchRequest({ config }), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.updateIntegrationConfig).not.toHaveBeenCalled()
  })

  it('不正な config は 400 を返し保存しない', async () => {
    mocks.integrationFindFirst.mockResolvedValue({ type: 'aws' })

    const res = await PATCH(
      makePatchRequest({ config: { roleArn: 'not-an-arn', regions: ['ap-northeast-1'] } }),
      mockCtx,
    )

    expect(res.status).toBe(400)
    expect(mocks.updateIntegrationConfig).not.toHaveBeenCalled()
  })

  it.each([
    { displayName: '-----BEGIN RSA PRIVATE KEY-----' },
    { config: { privateKey: '-----BEGIN RSA PRIVATE KEY-----' } },
  ])('キーの値とみられる文字列は 400 で拒否する: %j', async (body) => {
    const res = await PATCH(makePatchRequest(body), mockCtx)

    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('SECRET_DETECTED')
    expect(mocks.updateIntegrationConfig).not.toHaveBeenCalled()
  })

  it('config に許可されていないキーを混ぜても保存されない', async () => {
    mocks.integrationFindFirst.mockResolvedValue({ type: 'aws' })
    mocks.updateIntegrationConfig.mockResolvedValue({
      id: 'int-1',
      displayName: 'AWS',
      type: 'aws',
      status: 'active',
      updatedAt: new Date('2026-08-14T00:00:00Z'),
    })

    const res = await PATCH(
      makePatchRequest({
        config: {
          roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
          regions: ['ap-northeast-1'],
          // config は一覧 API でそのまま返るため、秘密情報を書き込めてはならない
          privateKey: 'dummy',
        },
      }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    expect(mocks.updateIntegrationConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        config: { roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner', regions: ['ap-northeast-1'] },
      }),
    )
  })

  it('displayName も config もない場合は 400 を返す', async () => {
    const res = await PATCH(makePatchRequest({}), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.renameIntegration).not.toHaveBeenCalled()
    expect(mocks.updateIntegrationConfig).not.toHaveBeenCalled()
  })

  it('admin は表示名を変更できる', async () => {
    const res = await PATCH(makePatchRequest({ displayName: '新しい名前' }), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.renameIntegration).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: 'int-1',
        organizationId: 'org-1',
        displayName: '新しい名前',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
    const body = await res.json()
    expect(body.integration.displayName).toBe('新しい名前')
  })

  it('表示名の前後の空白は除去される', async () => {
    await PATCH(makePatchRequest({ displayName: '  新しい名前  ' }), mockCtx)

    expect(mocks.renameIntegration).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: '新しい名前' }),
    )
  })

  it('空の表示名は 400 を返す', async () => {
    const res = await PATCH(makePatchRequest({ displayName: '   ' }), mockCtx)
    expect(res.status).toBe(400)
    expect(mocks.renameIntegration).not.toHaveBeenCalled()
  })

  it('200 文字を超える表示名は 400 を返す', async () => {
    const res = await PATCH(makePatchRequest({ displayName: 'a'.repeat(201) }), mockCtx)
    expect(res.status).toBe(400)
    expect(mocks.renameIntegration).not.toHaveBeenCalled()
  })

  it('credential を含むリクエストは 400 で拒否する（表示名以外は受け付けない）', async () => {
    const res = await PATCH(
      makePatchRequest({
        displayName: '新しい名前',
        credential: { type: 'github', privateKey: 'secret' },
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
    expect(mocks.renameIntegration).not.toHaveBeenCalled()
  })

  it('レスポンスに credential 情報を含めない', async () => {
    mocks.renameIntegration.mockResolvedValue({
      id: 'int-1',
      displayName: '新しい名前',
      type: 'github',
      status: 'active',
      updatedAt: new Date('2026-08-14T00:00:00Z'),
      config: { appId: '123', privateKey: 'LEAKED' },
    })

    const res = await PATCH(makePatchRequest({ displayName: '新しい名前' }), mockCtx)

    const text = await res.text()
    expect(text).not.toContain('LEAKED')
    expect(text).not.toContain('privateKey')
  })

  it('他組織のインテグレーションは 404 を返す', async () => {
    mocks.renameIntegration.mockRejectedValue(
      new mocks.IntegrationServiceError('インテグレーションが見つかりません', 'NOT_FOUND'),
    )

    const res = await PATCH(makePatchRequest({ displayName: '新しい名前' }), mockCtx)
    expect(res.status).toBe(404)
  })

  it('member は表示名を変更できない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)

    const res = await PATCH(makePatchRequest({ displayName: '新しい名前' }), mockCtx)
    expect(res.status).toBe(403)
    expect(mocks.renameIntegration).not.toHaveBeenCalled()
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await PATCH(makePatchRequest({ displayName: '新しい名前' }), mockCtx)
    expect(res.status).toBe(401)
  })
})

describe('DELETE /api/integrations/[id]（キーレス連携のテナント SA）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.deleteCredential.mockResolvedValue(undefined)
    mocks.hasOtherGCPIntegrations.mockResolvedValue(false)
    mocks.disableTenantServiceAccount.mockResolvedValue(true)
  })

  it('組織最後の GCP 接続を切断したらテナント SA を無効化する', async () => {
    const { tx } = makeTxMock([], [], 'gcp')
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)

    expect(res.status).toBe(204)
    expect(mocks.hasOtherGCPIntegrations).toHaveBeenCalledWith('org-1', 'int-1')
    expect(mocks.disableTenantServiceAccount).toHaveBeenCalledWith('org-1')
  })

  it('他の GCP 接続が残っていれば無効化しない', async () => {
    mocks.hasOtherGCPIntegrations.mockResolvedValue(true)
    const { tx } = makeTxMock([], [], 'gcp')
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)

    expect(res.status).toBe(204)
    expect(mocks.disableTenantServiceAccount).not.toHaveBeenCalled()
  })

  it('GCP 以外の切断では SA を触らない', async () => {
    const { tx } = makeTxMock([], [], 'github')
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)

    expect(mocks.hasOtherGCPIntegrations).not.toHaveBeenCalled()
    expect(mocks.disableTenantServiceAccount).not.toHaveBeenCalled()
  })

  it('無効化に失敗しても切断自体は成功させる', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.disableTenantServiceAccount.mockRejectedValue(new Error('IAM API down'))
    const { tx } = makeTxMock([], [], 'gcp')
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)

    expect(res.status).toBe(204)
  })
})

describe('GitHub Issues の接続', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'github_issues' })
    mocks.findActiveScanLog.mockResolvedValue(null)
    mocks.updateIntegrationConfig.mockResolvedValue({ id: 'int-1', type: 'github_issues' })
  })

  it.each([
    ['github_issues', 1],
    ['github', 0],
  ])('%s を切断したとき、紐付けを終えるのは %d 回', async (type, times) => {
    const { tx } = makeTxMock([], [], type)
    mocks.dbTransaction.mockImplementation((fn: (t: unknown) => unknown) => fn(tx))
    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)
    expect(res.ok).toBe(true)
    expect(mocks.endIssueLinksForIntegrationInTx).toHaveBeenCalledTimes(times)
    if (times > 0) {
      // 先に紐付けを終えると、その間に作られた紐付けが残る
      expect(tx.update.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.endIssueLinksForIntegrationInTx.mock.invocationCallOrder[0]!,
      )
    }
  })

  it('リポジトリの変更は、保存済みの認証情報で確かめてから保存する', async () => {
    const saved = { type: 'github_issues' }
    mocks.readGitHubIssuesCredential.mockResolvedValue(saved)
    mocks.verifyIssueIntegration.mockResolvedValue({ ok: true, repository: 'my-org/tasks' })
    const res = await PATCH(makePatchRequest({ config: { issueRepository: 'my-org/old', appId: '9' } }), mockCtx)
    expect(res.status).toBe(200)
    expect(mocks.readGitHubIssuesCredential).toHaveBeenCalledWith('int-1', 'org-1')
    expect(mocks.verifyIssueIntegration).toHaveBeenCalledWith(saved, 'my-org/old')
    expect(mocks.updateIntegrationConfig).toHaveBeenCalledWith(
      expect.objectContaining({ config: { issueRepository: 'my-org/tasks' } }),
    )
  })

  it('確かめられなければ変更しない', async () => {
    mocks.verifyIssueIntegration.mockResolvedValue({ ok: false, error: 'x' })
    const res = await PATCH(makePatchRequest({ config: { issueRepository: 'bad' } }), mockCtx)
    expect(res.status).toBe(400)
    expect(mocks.updateIntegrationConfig).not.toHaveBeenCalled()
  })
})
