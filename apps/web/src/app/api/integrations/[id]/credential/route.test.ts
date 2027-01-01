import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'
import { createPrivateKey, generateKeyPairSync } from 'node:crypto'

const mocks = vi.hoisted(() => ({
  findTenantServiceAccount: vi.fn().mockResolvedValue(null),
  auth: vi.fn(),
  verifyIssueIntegration: vi.fn(),
  connectOnePassword: vi.fn(),
  userFindFirst: vi.fn(),
  integrationFindFirst: vi.fn(),
  storeCredential: vi.fn(),
  deleteCredential: vi.fn(),
  recordIntegrationCredentialUpdate: vi.fn(),
  recordIntegrationCredentialDeletion: vi.fn(),
  syncManagedInventory: vi.fn(),
  releaseManagedInventory: vi.fn(),
  disableTenantServiceAccountIfUnused: vi.fn(),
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
  syncManagedInventory: mocks.syncManagedInventory,
  releaseManagedInventory: mocks.releaseManagedInventory,
  findTenantServiceAccount: mocks.findTenantServiceAccount,
  IssueLinkError: class extends Error {},
}))
vi.mock('@/lib/issue-integration', () => ({ verifyIssueIntegration: mocks.verifyIssueIntegration }))
vi.mock('@seiton/onepassword', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@seiton/onepassword')>()),
  connectOnePassword: mocks.connectOnePassword,
}))
vi.mock('@/lib/gcp-tenant-provisioning', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/gcp-tenant-provisioning')>()),
  disableTenantServiceAccountIfUnused: mocks.disableTenantServiceAccountIfUnused,
}))
vi.mock('drizzle-orm', () => ({
  isNull: vi.fn(),
  and: (...args: unknown[]) => args,
  eq: (a: unknown, b: unknown) => [a, b],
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

import { OnePasswordConnectionError } from '@seiton/onepassword'
import { PUT, DELETE } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-2', organizationId: 'org-1', role: 'member' } }

// GitHub からダウンロードした .pem と同じ PKCS#1 形式のテスト鍵
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pkcs1Pem = privateKey.export({ type: 'pkcs1', format: 'pem' }) as string
const pkcs8Pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string

function gcpBody(privateKeyValue: string = pkcs8Pem) {
  return {
    type: 'gcp',
    serviceAccountKeyJson: JSON.stringify({
      type: 'service_account',
      project_id: 'admin-seiton',
      private_key_id: 'key-id',
      private_key: privateKeyValue,
      client_email: 'seiton-scan@admin-seiton.iam.gserviceaccount.com',
    }),
    authMethod: 'service_account_key',
    scope: 'organization',
    organizationId: '761723565559',
  }
}
// 秘密鍵が漏れていないことを確認するための、鍵本文の一部
const PRIVATE_KEY_FRAGMENT = pkcs1Pem.split('\n')[1] as string

function githubBody(privateKeyValue: string = pkcs1Pem) {
  return {
    type: 'github',
    appId: '12345',
    privateKey: privateKeyValue,
    installationId: 678,
    method: 'private_key',
  }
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

function makePutRequest(body: Record<string, unknown>): NextRequest {
  return makeRequest('PUT', body)
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  mocks.auth.mockResolvedValue(ADMIN_SESSION)
  mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'github' })
  mocks.storeCredential.mockResolvedValue(undefined)
  mocks.deleteCredential.mockResolvedValue(undefined)
  mocks.recordIntegrationCredentialUpdate.mockResolvedValue(undefined)
  mocks.recordIntegrationCredentialDeletion.mockResolvedValue(undefined)
  mocks.syncManagedInventory.mockResolvedValue({ outcome: 'repaired' })
  mocks.releaseManagedInventory.mockResolvedValue(undefined)
})

describe('PUT /api/integrations/[id]/credential', () => {
  it('admin は credential を上書きできる', async () => {
    const res = await PUT(makePutRequest(githubBody()), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.storeCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: 'int-1',
        organizationId: 'org-1',
        integrationType: 'github',
      }),
    )
  })

  it('正常な GitHub App 秘密鍵は PKCS#8 に正規化して保存する', async () => {
    const res = await PUT(makePutRequest(githubBody(pkcs1Pem)), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.storeCredential).toHaveBeenCalledTimes(1)
    const stored = mocks.storeCredential.mock.calls[0]?.[0] as {
      payload: { privateKey: string }
    }
    expect(stored.payload.privateKey).toContain('-----BEGIN PRIVATE KEY-----')
    expect(() => createPrivateKey(stored.payload.privateKey)).not.toThrow()
  })

  it('改行が失われた秘密鍵は修復して保存する', async () => {
    const mangled = pkcs1Pem.replace(/\n/g, ' ')
    const res = await PUT(makePutRequest(githubBody(mangled)), mockCtx)

    expect(res.status).toBe(200)
    const stored = mocks.storeCredential.mock.calls[0]?.[0] as {
      payload: { privateKey: string }
    }
    expect(() => createPrivateKey(stored.payload.privateKey)).not.toThrow()
  })

  it('パースできない秘密鍵は 400 を返し保存しない', async () => {
    const res = await PUT(
      makePutRequest(
        githubBody('-----BEGIN RSA PRIVATE KEY-----\ndummy-key\n-----END RSA PRIVATE KEY-----'),
      ),
      mockCtx,
    )

    expect(res.status).toBe(400)
    const data = (await res.json()) as { error: string }
    expect(data.error).toContain('秘密鍵の本文が壊れています')
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('上限を超える長さの秘密鍵は 400 を返す', async () => {
    const oversized = `-----BEGIN RSA PRIVATE KEY-----\n${'A'.repeat(20000)}\n-----END RSA PRIVATE KEY-----`
    const res = await PUT(makePutRequest(githubBody(oversized)), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('途中で切れた秘密鍵は 400 を返す', async () => {
    const truncated = `${pkcs1Pem.slice(0, 300)}\n-----END RSA PRIVATE KEY-----\n`
    const res = await PUT(makePutRequest(githubBody(truncated)), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('上書き後に表示用 config を更新し、監査ログを記録する', async () => {
    await PUT(makePutRequest(githubBody()), mockCtx)

    expect(mocks.recordIntegrationCredentialUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: 'int-1',
        organizationId: 'org-1',
        publicConfig: { appId: '12345', installationId: 678 },
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
  })

  it('表示用 config に秘密鍵を含めない', async () => {
    await PUT(makePutRequest(githubBody()), mockCtx)

    const call = mocks.recordIntegrationCredentialUpdate.mock.calls[0]?.[0] as {
      publicConfig: Record<string, unknown>
    }
    const serialized = JSON.stringify(call.publicConfig)
    expect(serialized).not.toContain(PRIVATE_KEY_FRAGMENT)
    expect(serialized).not.toContain('PRIVATE KEY')
  })

  it('レスポンスに保存した credential を含めない', async () => {
    const res = await PUT(makePutRequest(githubBody()), mockCtx)

    const text = await res.text()
    expect(text).toBe(JSON.stringify({ success: true }))
    expect(text).not.toContain(PRIVATE_KEY_FRAGMENT)
  })

  it('保存後の config 更新に失敗しても 200 + warning を返す（認証情報は差し替え済みのため）', async () => {
    mocks.recordIntegrationCredentialUpdate.mockRejectedValue(new Error('db down'))

    const res = await PUT(makePutRequest(githubBody()), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.warning).toBeTruthy()
    expect(mocks.storeCredential).toHaveBeenCalled()
  })

  it('インテグレーションの種別と一致しない credential は 400 を返す', async () => {
    mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'gcp' })

    const res = await PUT(makePutRequest(githubBody()), mockCtx)

    expect(res.status).toBe(400)
    const data = (await res.json()) as { error: string }
    expect(data.error).toContain('一致しません')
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

  it('パースできない private_key を含む SA キー JSON は 400 を返す', async () => {
    mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'gcp' })

    const res = await PUT(makeRequest('PUT', gcpBody('broken-private-key')), mockCtx)

    expect(res.status).toBe(400)
    const data = (await res.json()) as { error: string }
    expect(data.error).toContain('private_key')
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('literal な \\n で壊れた private_key は修復して保存する', async () => {
    mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'gcp' })

    const res = await PUT(makeRequest('PUT', gcpBody(pkcs8Pem.replace(/\n/g, '\\n'))), mockCtx)

    expect(res.status).toBe(200)
    const stored = mocks.storeCredential.mock.calls[0]?.[0] as {
      payload: { serviceAccountKeyJson: string }
    }
    const parsed = JSON.parse(stored.payload.serviceAccountKeyJson) as Record<string, string>
    expect(parsed['private_key']).toBe(pkcs8Pem)
    expect(parsed['client_email']).toBe('seiton-scan@admin-seiton.iam.gserviceaccount.com')
  })

  it('存在しない / 他組織のインテグレーションは 404 を返し、保存しない', async () => {
    mocks.integrationFindFirst.mockResolvedValue(undefined)

    const res = await PUT(makePutRequest(githubBody()), mockCtx)
    expect(res.status).toBe(404)
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('member は credential を上書きできない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)

    const res = await PUT(makePutRequest(githubBody()), mockCtx)
    expect(res.status).toBe(403)
    expect(mocks.storeCredential).not.toHaveBeenCalled()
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
    // 管理レコードの解除は credentials DB からの削除より先に実行される
    //（解除だけが失敗して「キーを保持していないのにロックが残る」状態を作らないため）
    expect(mocks.releaseManagedInventory).toHaveBeenCalledWith(
      expect.objectContaining({ integrationId: 'int-1', deleteCredential: false }),
    )
    const releaseOrder = mocks.releaseManagedInventory.mock.invocationCallOrder[0]!
    const deleteOrder = mocks.deleteCredential.mock.invocationCallOrder[0]!
    expect(releaseOrder).toBeLessThan(deleteOrder)
  })

  it('管理レコードの解除に失敗した場合は credential を削除しない', async () => {
    mocks.releaseManagedInventory.mockRejectedValue(new Error('db down'))

    await expect(DELETE(makeRequest('DELETE'), mockCtx)).rejects.toThrow('db down')
    expect(mocks.deleteCredential).not.toHaveBeenCalled()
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

describe('PUT /api/integrations/[id]/credential（GitHub Issues）', () => {
  const body = () => ({ type: 'github_issues', appId: '123', installationId: 456, privateKey: pkcs1Pem })

  beforeEach(() => {
    mocks.integrationFindFirst.mockResolvedValue({
      id: 'int-1',
      type: 'github_issues',
      config: { issueRepository: 'my-org/tasks' },
    })
  })

  it('保存済みのリポジトリで使えることを確かめてから保存する', async () => {
    mocks.verifyIssueIntegration.mockResolvedValue({ ok: true, repository: 'my-org/tasks' })
    expect((await PUT(makePutRequest(body()), mockCtx)).status).toBe(200)
    expect(mocks.verifyIssueIntegration).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'github_issues', appId: '123' }),
      'my-org/tasks',
    )
    expect(mocks.storeCredential).toHaveBeenCalledTimes(1)
  })

  it('使えなければ 400 を返し、保存済みの認証情報を残す', async () => {
    mocks.verifyIssueIntegration.mockResolvedValue({ ok: false, error: '使えません' })
    expect((await PUT(makePutRequest(body()), mockCtx)).status).toBe(400)
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })
})

describe('PUT /api/integrations/[id]/credential（1Password）', () => {
  const body = { type: 'onepassword', serviceAccountToken: `ops_${'A'.repeat(40)}` }

  beforeEach(() => {
    mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'onepassword', displayName: '1Password', config: {} })
  })

  it('1Password に接続できるトークンで上書きする', async () => {
    mocks.connectOnePassword.mockResolvedValue({})
    expect((await PUT(makeRequest('PUT', body), mockCtx)).status).toBe(200)
    expect(mocks.connectOnePassword).toHaveBeenCalledWith(body.serviceAccountToken)
    expect(mocks.storeCredential).toHaveBeenCalled()
  })

  it('接続できなければ 400 で理由を返し、保存済みのトークンを残す', async () => {
    const error = new OnePasswordConnectionError('INVALID_TOKEN')
    mocks.connectOnePassword.mockRejectedValue(error)
    const res = await PUT(makeRequest('PUT', body), mockCtx)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: error.message })
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })
})

describe('キーレスをやめたときのテナント SA', () => {
  const KEYLESS = { id: 'int-1', type: 'anthropic', config: { anthropicAuthMethod: 'workload_identity' } }
  const adminBody = { type: 'anthropic', adminApiKey: `sk-ant-admin01-${'A'.repeat(60)}` }

  it('キーレスから Admin API Key に切り替えたら、使われなくなった SA を止める', async () => {
    mocks.integrationFindFirst.mockResolvedValue(KEYLESS)

    expect((await PUT(makePutRequest(adminBody), mockCtx)).status).toBe(200)
    expect(mocks.disableTenantServiceAccountIfUnused).toHaveBeenCalledWith('org-1', 'int-1')
  })

  it('もともと Admin API Key なら SA を触らない', async () => {
    mocks.integrationFindFirst.mockResolvedValue({ ...KEYLESS, config: {} })

    expect((await PUT(makePutRequest(adminBody), mockCtx)).status).toBe(200)
    expect(mocks.disableTenantServiceAccountIfUnused).not.toHaveBeenCalled()
  })

  it('キーレスの認証情報を削除したら、使われなくなった SA を止める', async () => {
    mocks.integrationFindFirst.mockResolvedValue(KEYLESS)

    expect((await DELETE(makeRequest('DELETE'), mockCtx)).status).toBe(204)
    expect(mocks.disableTenantServiceAccountIfUnused).toHaveBeenCalledWith('org-1', 'int-1')
  })
})
