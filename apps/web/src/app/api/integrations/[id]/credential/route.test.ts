import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindFirst: vi.fn(),
  integrationFindFirst: vi.fn(),
  storeCredential: vi.fn(),
  deleteCredential: vi.fn(),
  hasCredential: vi.fn(),
  recordIntegrationCredentialUpdate: vi.fn(),
  recordIntegrationCredentialDeletion: vi.fn(),
}))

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
  recordIntegrationCredentialUpdate: mocks.recordIntegrationCredentialUpdate,
  recordIntegrationCredentialDeletion: mocks.recordIntegrationCredentialDeletion,
}))
vi.mock('@seiton/credentials-db', async () => {
  // extractPublicIntegrationConfig は実装をそのまま使い、
  // ルート経由でも秘密情報が config に載らないことを検証する
  const actual = await vi.importActual<typeof import('@seiton/credentials-db/public-config')>(
    '@seiton/credentials-db/public-config',
  )
  return {
    storeCredential: mocks.storeCredential,
    deleteCredential: mocks.deleteCredential,
    extractPublicIntegrationConfig: actual.extractPublicIntegrationConfig,
  }
})
vi.mock('@seiton/credentials-db/reader', () => ({ hasCredential: mocks.hasCredential }))

import { GET, PUT, DELETE } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-2', organizationId: 'org-1', role: 'member' } }

const GH_PRIVATE_KEY = '-----BEGIN RSA PRIVATE KEY-----\ntop-secret\n-----END RSA PRIVATE KEY-----'

const validGitHubCredential = {
  type: 'github',
  appId: '123456',
  privateKey: GH_PRIVATE_KEY,
  installationId: 78901234,
  method: 'private_key',
}

const mockCtx = { params: Promise.resolve({ id: 'int-1' }) }

function makeRequest(method: string, body?: unknown): NextRequest {
  const url = 'http://localhost/api/integrations/int-1/credential'
  const req = new Request(url, {
    method,
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  }) as unknown as NextRequest
  Object.defineProperty(req, 'nextUrl', { value: new URL(url), writable: false })
  return req
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  mocks.auth.mockResolvedValue(ADMIN_SESSION)
  mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'github' })
  mocks.storeCredential.mockResolvedValue(undefined)
  mocks.deleteCredential.mockResolvedValue(undefined)
  mocks.hasCredential.mockResolvedValue(true)
  mocks.recordIntegrationCredentialUpdate.mockResolvedValue(undefined)
  mocks.recordIntegrationCredentialDeletion.mockResolvedValue(undefined)
})

describe('GET /api/integrations/[id]/credential', () => {
  it('存在有無のみを返し、credential の値は返さない', async () => {
    const res = await GET(makeRequest('GET'), mockCtx)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ hasCredential: true })
  })

  it('他組織のインテグレーションは 404 を返す', async () => {
    mocks.integrationFindFirst.mockResolvedValue(undefined)

    const res = await GET(makeRequest('GET'), mockCtx)
    expect(res.status).toBe(404)
    expect(mocks.hasCredential).not.toHaveBeenCalled()
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await GET(makeRequest('GET'), mockCtx)
    expect(res.status).toBe(401)
  })
})

describe('PUT /api/integrations/[id]/credential', () => {
  it('admin は credential を上書きできる', async () => {
    const res = await PUT(makeRequest('PUT', validGitHubCredential), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.storeCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: 'int-1',
        organizationId: 'org-1',
        integrationType: 'github',
        payload: validGitHubCredential,
      }),
    )
  })

  it('上書き後に表示用 config を更新し、監査ログを記録する', async () => {
    await PUT(makeRequest('PUT', validGitHubCredential), mockCtx)

    expect(mocks.recordIntegrationCredentialUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: 'int-1',
        organizationId: 'org-1',
        publicConfig: { appId: '123456', installationId: 78901234 },
        actorType: 'user',
        actorId: 'user-1',
      }),
    )
  })

  it('表示用 config に秘密鍵を含めない', async () => {
    await PUT(makeRequest('PUT', validGitHubCredential), mockCtx)

    const call = mocks.recordIntegrationCredentialUpdate.mock.calls[0]?.[0] as {
      publicConfig: Record<string, unknown>
    }
    const serialized = JSON.stringify(call.publicConfig)
    expect(serialized).not.toContain('top-secret')
    expect(serialized).not.toContain('PRIVATE KEY')
  })

  it('レスポンスに保存した credential を含めない', async () => {
    const res = await PUT(makeRequest('PUT', validGitHubCredential), mockCtx)

    const text = await res.text()
    expect(text).toBe(JSON.stringify({ success: true }))
    expect(text).not.toContain('top-secret')
  })

  it('保存後の config 更新に失敗しても 200 + warning を返す（認証情報は差し替え済みのため）', async () => {
    mocks.recordIntegrationCredentialUpdate.mockRejectedValue(new Error('db down'))

    const res = await PUT(makeRequest('PUT', validGitHubCredential), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.warning).toBeTruthy()
    expect(mocks.storeCredential).toHaveBeenCalled()
  })

  it('インテグレーション種別と一致しない credential は 400 を返す', async () => {
    mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'gcp' })

    const res = await PUT(makeRequest('PUT', validGitHubCredential), mockCtx)
    expect(res.status).toBe(400)
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('不正な SA キー JSON は 400 を返す', async () => {
    mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'gcp' })

    const res = await PUT(
      makeRequest('PUT', {
        type: 'gcp',
        serviceAccountKeyJson: 'not-a-json',
        organizationId: null,
        projectId: null,
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('他組織のインテグレーションは 404 を返し、保存しない', async () => {
    mocks.integrationFindFirst.mockResolvedValue(undefined)

    const res = await PUT(makeRequest('PUT', validGitHubCredential), mockCtx)
    expect(res.status).toBe(404)
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('member は credential を上書きできない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)

    const res = await PUT(makeRequest('PUT', validGitHubCredential), mockCtx)
    expect(res.status).toBe(403)
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await PUT(makeRequest('PUT', validGitHubCredential), mockCtx)
    expect(res.status).toBe(401)
  })
})

describe('DELETE /api/integrations/[id]/credential', () => {
  it('admin は credential を削除し、監査ログを記録する', async () => {
    const res = await DELETE(makeRequest('DELETE'), mockCtx)

    expect(res.status).toBe(204)
    expect(mocks.deleteCredential).toHaveBeenCalledWith('int-1', 'org-1')
    expect(mocks.recordIntegrationCredentialDeletion).toHaveBeenCalledWith(
      expect.objectContaining({ integrationId: 'int-1', organizationId: 'org-1' }),
    )
  })

  it('監査ログ記録に失敗しても 204 を返す（credential は削除済みのため）', async () => {
    mocks.recordIntegrationCredentialDeletion.mockRejectedValue(new Error('db down'))

    const res = await DELETE(makeRequest('DELETE'), mockCtx)

    expect(res.status).toBe(204)
    expect(mocks.deleteCredential).toHaveBeenCalled()
  })

  it('他組織のインテグレーションは 404 を返し、削除しない', async () => {
    mocks.integrationFindFirst.mockResolvedValue(undefined)

    const res = await DELETE(makeRequest('DELETE'), mockCtx)
    expect(res.status).toBe(404)
    expect(mocks.deleteCredential).not.toHaveBeenCalled()
  })

  it('member は credential を削除できない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)

    const res = await DELETE(makeRequest('DELETE'), mockCtx)
    expect(res.status).toBe(403)
    expect(mocks.deleteCredential).not.toHaveBeenCalled()
  })
})
