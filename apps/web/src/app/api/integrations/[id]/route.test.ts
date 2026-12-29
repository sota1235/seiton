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
    readGitHubIssuesCredential: vi.fn(),
    verifyIssueIntegration: vi.fn(),
    disconnectIntegration: vi.fn(),
    userFindFirst: vi.fn(),
    deleteCredential: vi.fn(),
    renameIntegration: vi.fn(),
    updateIntegrationConfig: vi.fn(),
    integrationFindFirst: vi.fn(),
    findActiveScanLog: vi.fn(),
    disableTenantServiceAccountIfUnused: vi.fn(),
    IntegrationServiceError,
  }
})

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
      integrations: { findFirst: mocks.integrationFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  integrations: { id: 'id', organizationId: 'organizationId' },
  disconnectIntegration: mocks.disconnectIntegration,
  renameIntegration: mocks.renameIntegration,
  updateIntegrationConfig: mocks.updateIntegrationConfig,
  findActiveScanLog: mocks.findActiveScanLog,
  IntegrationServiceError: mocks.IntegrationServiceError,
  IssueLinkError: class extends Error {},
}))
vi.mock('@seiton/credentials-db/reader', () => ({ readGitHubIssuesCredential: mocks.readGitHubIssuesCredential }))
vi.mock('@/lib/issue-integration', () => ({ verifyIssueIntegration: mocks.verifyIssueIntegration }))
vi.mock('@seiton/queue', () => ({ SCAN_ACTIVE_WINDOW_MINUTES: 30 }))
vi.mock('@/lib/gcp-tenant-provisioning', () => ({
  disableTenantServiceAccountIfUnused: mocks.disableTenantServiceAccountIfUnused,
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

describe('DELETE /api/integrations/[id]', () => {
  const disconnect = (query = '') =>
    DELETE(makeRequest(`http://localhost/api/integrations/int-1${query}`), mockCtx)

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.deleteCredential.mockResolvedValue(undefined)
    mocks.findActiveScanLog.mockResolvedValue(undefined)
    mocks.disconnectIntegration.mockResolvedValue({ id: 'int-1', type: 'github', config: {} })
    mocks.disableTenantServiceAccountIfUnused.mockResolvedValue(undefined)
  })

  // どのデータを残し、どれを消すかは integration-service.integration.test.ts で確かめる
  it.each([
    ['', false],
    ['?deleteAssociatedData=true', true],
    ['?deleteAssociatedData=1', false],
  ])('切断し、預かっていた認証情報を削除する（%s）', async (query, deleteAssociatedData) => {
    const res = await disconnect(query)

    expect(res.status).toBe(204)
    expect(mocks.disconnectIntegration).toHaveBeenCalledWith({
      integrationId: 'int-1',
      organizationId: 'org-1',
      deleteAssociatedData,
      deleteCredential: expect.any(Function),
      actor: { actorType: 'user', actorId: 'user-1' },
    })
    // 認証情報の削除は、切断と一緒に取り消せるようサービス層が呼ぶ
    expect(mocks.deleteCredential).not.toHaveBeenCalled()
    await mocks.disconnectIntegration.mock.calls[0]?.[0].deleteCredential()
    expect(mocks.deleteCredential).toHaveBeenCalledWith('int-1', 'org-1')
  })

  it('自組織にない接続は 404 を返し、認証情報にもテナント SA にも触らない', async () => {
    mocks.disconnectIntegration.mockRejectedValue(new mocks.IntegrationServiceError('x', 'NOT_FOUND'))

    expect((await disconnect()).status).toBe(404)
    expect(mocks.deleteCredential).not.toHaveBeenCalled()
    expect(mocks.disableTenantServiceAccountIfUnused).not.toHaveBeenCalled()
  })

  it('スキャンの実行中（queued / running のログがある）は 409 で切断を拒否し、何も変更しない', async () => {
    mocks.findActiveScanLog.mockResolvedValue({ id: 'log-1', status: 'running', createdAt: new Date() })

    const res = await disconnect()

    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('スキャンの実行中は切断できません')
    expect(mocks.findActiveScanLog).toHaveBeenCalledWith('int-1', 'org-1', 30)
    expect(mocks.disconnectIntegration).not.toHaveBeenCalled()
    expect(mocks.deleteCredential).not.toHaveBeenCalled()
  })

  it('member はインテグレーションを切断できない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)

    expect((await disconnect()).status).toBe(403)
    expect(mocks.disconnectIntegration).not.toHaveBeenCalled()
  })

  // Admin API Key 方式の Anthropic は、キーレスの接続の準備中かもしれないため触らない
  it.each([
    ['gcp', {}, 1],
    ['anthropic', { anthropicAuthMethod: 'workload_identity' }, 1],
    ['anthropic', { anthropicAuthMethod: 'admin_api_key' }, 0],
    ['github', {}, 0],
  ])('%s（%j）を切断したとき、使われなくなったテナント SA を止めるのは %d 回', async (type, config, times) => {
    mocks.disconnectIntegration.mockResolvedValue({ id: 'int-1', type, config })

    expect((await disconnect()).status).toBe(204)
    expect(mocks.disableTenantServiceAccountIfUnused.mock.calls).toEqual(
      Array.from({ length: times }, () => ['org-1', 'int-1']),
    )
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
})

describe('GitHub Issues の接続', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'github_issues' })
    mocks.updateIntegrationConfig.mockResolvedValue({ id: 'int-1', type: 'github_issues' })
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
