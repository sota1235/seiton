import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindFirst: vi.fn(),
  provisionTenantServiceAccount: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  findTenantServiceAccount: vi.fn(),
  markTenantServiceAccountDisabled: vi.fn(),
  recordTenantServiceAccount: vi.fn(),
}))
vi.mock('drizzle-orm', () => ({
  isNull: vi.fn(),
  and: (...conditions: unknown[]) => conditions,
  eq: (a: unknown, b: unknown) => [a, b],
}))
// エラーコード→ステータスの対応を検証したいので、モジュールは実物を使い
// GCP を呼ぶ provisionTenantServiceAccount だけ差し替える
vi.mock('@/lib/gcp-tenant-provisioning', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/gcp-tenant-provisioning')>()
  return { ...actual, provisionTenantServiceAccount: mocks.provisionTenantServiceAccount }
})

import { POST } from './route'
import { TenantProvisioningError } from '@/lib/gcp-tenant-provisioning'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-2', organizationId: 'org-1', role: 'member' } }
const TENANT_EMAIL = 'tenant-abc@seiton-agents-staging.iam.gserviceaccount.com'

function makeRequest(): NextRequest {
  const url = 'http://localhost/api/integrations/gcp/tenant-service-account'
  const req = new Request(url, { method: 'POST' }) as unknown as NextRequest
  Object.defineProperty(req, 'nextUrl', { value: new URL(url), writable: false })
  return req
}

const mockCtx = { params: Promise.resolve({}) }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue(ADMIN_SESSION)
  mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
})

describe('POST /api/integrations/gcp/tenant-service-account', () => {
  it('発行した SA のメールアドレスと一意の ID だけを返す', async () => {
    mocks.provisionTenantServiceAccount.mockResolvedValue({ email: TENANT_EMAIL, uniqueId: '101', accountId: 'tenant-abc' })

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ email: TENANT_EMAIL, uniqueId: '101' })
    // SA はセッションの組織から決める（クライアントの入力を渡さない）
    expect(mocks.provisionTenantServiceAccount).toHaveBeenCalledWith('org-1')
  })

  it('integration:create 権限がなければ 403', async () => {
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.provisionTenantServiceAccount).not.toHaveBeenCalled()
  })

  it('キーレス未構成（NOT_CONFIGURED）はキー方式へ誘導する 503', async () => {
    mocks.provisionTenantServiceAccount.mockRejectedValue(
      new TenantProvisioningError('キーレス連携が利用できません', 'NOT_CONFIGURED'),
    )

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(503)
    const body = (await res.json()) as { error: string }
    expect(body.error).toContain('キーレス連携を利用できません')
  })

  it('組織 ID から SA を導出できない場合は 400', async () => {
    mocks.provisionTenantServiceAccount.mockRejectedValue(
      new TenantProvisioningError('この組織ではキーレス連携を利用できません', 'INVALID_ORGANIZATION_ID'),
    )

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(400)
  })

  it('IAM API の失敗（PROVISIONING_FAILED）は 502', async () => {
    mocks.provisionTenantServiceAccount.mockRejectedValue(
      new TenantProvisioningError('テナント用サービスアカウントの作成に失敗しました', 'PROVISIONING_FAILED'),
    )

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(502)
    expect((await res.json()) as { error: string }).toEqual({
      error: 'テナント用サービスアカウントの作成に失敗しました',
    })
  })

  it('想定外のエラーは詳細を返さず 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.provisionTenantServiceAccount.mockRejectedValue(new Error('boom with internal details'))

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(500)
    const body = (await res.json()) as { error: string }
    expect(body.error).not.toContain('boom')
  })
})
