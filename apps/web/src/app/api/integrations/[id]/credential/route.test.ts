import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'
import { createPrivateKey, generateKeyPairSync } from 'node:crypto'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  integrationFindFirst: vi.fn(),
  userFindFirst: vi.fn(),
  storeCredential: vi.fn(),
  deleteCredential: vi.fn(),
  hasCredential: vi.fn(),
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
}))
vi.mock('drizzle-orm', () => ({
  and: (...args: unknown[]) => args,
  eq: (a: unknown, b: unknown) => [a, b],
}))
vi.mock('@seiton/credentials-db', () => ({
  storeCredential: mocks.storeCredential,
  deleteCredential: mocks.deleteCredential,
}))
vi.mock('@seiton/credentials-db/reader', () => ({
  hasCredential: mocks.hasCredential,
}))

import { PUT } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }

// GitHub からダウンロードした .pem と同じ PKCS#1 形式のテスト鍵
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pkcs1Pem = privateKey.export({ type: 'pkcs1', format: 'pem' }) as string

function makePutRequest(body: Record<string, unknown>): NextRequest {
  const url = 'http://localhost/api/integrations/int-1/credential'
  const req = new Request(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
  Object.defineProperty(req, 'nextUrl', { value: new URL(url), writable: false })
  return req
}

const mockCtx = { params: Promise.resolve({ id: 'int-1' }) }

function githubBody(privateKeyValue: string) {
  return {
    type: 'github',
    appId: '12345',
    privateKey: privateKeyValue,
    installationId: 678,
    method: 'private_key',
  }
}

describe('PUT /api/integrations/[id]/credential', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'github' })
    mocks.storeCredential.mockResolvedValue(undefined)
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
    expect(data.error).toContain('秘密鍵をパースできませんでした')
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('インテグレーションの種別と一致しない credential は 400 を返す', async () => {
    mocks.integrationFindFirst.mockResolvedValue({ id: 'int-1', type: 'gcp' })

    const res = await PUT(makePutRequest(githubBody(pkcs1Pem)), mockCtx)

    expect(res.status).toBe(400)
    const data = (await res.json()) as { error: string }
    expect(data.error).toContain('一致しません')
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('存在しないインテグレーションには 404 を返す', async () => {
    mocks.integrationFindFirst.mockResolvedValue(undefined)

    const res = await PUT(makePutRequest(githubBody(pkcs1Pem)), mockCtx)

    expect(res.status).toBe(404)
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
})
