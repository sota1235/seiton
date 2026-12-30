import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'
import type { ApiTokenScope } from '@seiton/shared'

const mocks = vi.hoisted(() => {
  // 実際の @seiton/db を読み込むため、import 時の検証を通す（接続はしない）
  process.env['DATABASE_URL'] ??= 'postgresql://unused:unused@127.0.0.1:1/unused'
  return { auth: vi.fn(), authenticateApiToken: vi.fn() }
})

vi.mock('@/lib/auth', () => ({ auth: mocks.auth, handlers: {} }))
vi.mock('@seiton/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@seiton/db')>()),
  authenticateApiToken: mocks.authenticateApiToken,
  // 組織が見つからない扱いにし、トークンが受け付けられたルートもハンドラの手前（401）で止める
  db: { query: { organizations: { findFirst: vi.fn().mockResolvedValue(undefined) } } },
}))

const API_DIR = path.resolve(__dirname, '../app/api')
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

/** セッション・API トークン以外の方法で認証する、または認証なしで公開しているルート */
const PUBLIC_ROUTES = [
  'auth/[...nextauth]',
  'health',
  // コードと PKCE の code_verifier で認証する
  'cli/auth/exchange',
  // リフレッシュトークンで認証する
  'cli/auth/refresh',
  'cli/auth/revoke',
]

/**
 * API トークン（write スコープ）で呼べる変更系ルート。docs/specs/spec-cli.md §13 に対応する。
 * ルートを追加してこのテストが落ちたら、トークンに許すならここへ追加し、許さないなら sessionOnly を付ける
 */
const TOKEN_WRITABLE = [
  'DELETE inventory/[nhiId]/admins',
  'DELETE inventory/credentials/[credentialId]',
  'DELETE inventory/credentials/[credentialId]/admins',
  'DELETE inventory/credentials/[credentialId]/links',
  'DELETE inventory/credentials/[credentialId]/replacement',
  'DELETE inventory/locations/[locationId]',
  'DELETE notes/[noteId]',
  'DELETE notes/[noteId]/admins/[userId]',
  'DELETE notes/[noteId]/credentials/[credentialId]',
  'PATCH inventory/[nhiId]',
  'PATCH inventory/credentials/[credentialId]',
  'PATCH inventory/locations/[locationId]',
  'PATCH notes/[noteId]',
  'POST integrations/[id]/scan',
  'POST inventory/[nhiId]/admins',
  'POST inventory/credentials',
  'POST inventory/credentials/[credentialId]/admins',
  'POST inventory/credentials/[credentialId]/links',
  'POST inventory/credentials/[credentialId]/manual-locations',
  'POST inventory/credentials/[credentialId]/planned-action',
  'POST inventory/credentials/[credentialId]/replacement',
  'POST inventory/credentials/[credentialId]/restore',
  'POST inventory/locations',
  'POST inventory/locations/[locationId]/restore',
  'POST leaks/import',
  'POST notes',
  'POST notes/[noteId]/admins',
  'POST notes/[noteId]/credentials',
]

/** 拡張用ルートの Origin 検査を通し、その先のトークン判定まで到達させる */
const EXTENSION_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop'

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>
type RouteEntry = { route: string; method: (typeof METHODS)[number]; handler: Handler }

const routes: RouteEntry[] = []
for (const file of fs.readdirSync(API_DIR, { recursive: true, encoding: 'utf8' })) {
  if (path.basename(file) !== 'route.ts') continue
  const route = path.dirname(file).split(path.sep).join('/')
  if (PUBLIC_ROUTES.includes(route)) continue
  const mod = (await import(path.join(API_DIR, file))) as Partial<Record<string, Handler>>
  for (const method of METHODS) {
    const handler = mod[method]
    if (handler) routes.push({ route, method, handler })
  }
}

async function callWithToken({ route, method, handler }: RouteEntry) {
  const req = new Request(`http://localhost/api/${route}`, {
    method,
    headers: {
      Authorization: `Bearer seiton_pat_${'a'.repeat(43)}`,
      Origin: EXTENSION_ORIGIN,
      'x-seiton-client': 'extension',
      'Content-Type': 'application/json',
    },
  }) as unknown as NextRequest
  const res = await handler(req, { params: Promise.resolve({}) })
  return { status: res.status, code: ((await res.json()) as { code?: string }).code }
}

describe('API トークンによるルートへのアクセス', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_SECRET', 'x'.repeat(32))
    vi.stubEnv('EXTENSION_ALLOWED_ORIGINS', EXTENSION_ORIGIN)
  })

  it.each(routes)('$method $route は無効なトークンを 401 で拒否する', async (entry) => {
    mocks.authenticateApiToken.mockResolvedValue({ ok: false, code: 'TOKEN_INVALID' })

    // proxy.ts はトークン付きのリクエストを素通しするため、ルート自身の認証が唯一の関門になる
    expect((await callWithToken(entry)).status).toBe(401)
  })

  const mockScope = (scope: ApiTokenScope) =>
    mocks.authenticateApiToken.mockResolvedValue({
      ok: true,
      token: {
        // 回数の上限はトークンごとに数えるため、テスト同士で分け合わないようにする
        id: `tok-${scope}`, organizationId: 'org-1', userId: 'user-1', name: 'laptop', scope, expiresAt: new Date(),
      },
    })

  it('leak_import スコープのトークンで呼べるのは、読み取りも含めて取り込みだけ', async () => {
    mockScope('leak_import')

    const callable: string[] = []
    for (const entry of routes) {
      if (entry.route.startsWith('internal/')) continue
      const { code } = await callWithToken(entry)
      if (code !== 'TOKEN_NOT_ALLOWED' && code !== 'TOKEN_SCOPE') callable.push(`${entry.method} ${entry.route}`)
    }

    expect(callable).toEqual(['POST leaks/import'])
  })

  it('write スコープのトークンで呼べる変更系ルートは、許可した一覧と一致する', async () => {
    mockScope('write')

    const writable: string[] = []
    for (const entry of routes) {
      if (entry.method === 'GET' || entry.route.startsWith('internal/')) continue
      const { code } = await callWithToken(entry)
      if (code !== 'TOKEN_NOT_ALLOWED') writable.push(`${entry.method} ${entry.route}`)
    }

    expect(writable.sort()).toEqual(TOKEN_WRITABLE)
  })
})
