import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => {
  // @seiton/db は読み込むときに接続先を求める。DB は使わないので、つながらない値でよい
  process.env['DATABASE_URL'] ??= 'postgresql://unused:unused@127.0.0.1:1/unused'
  return {
    auth: vi.fn(),
    userFindFirst: vi.fn(),
    list: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    getScanQueue: vi.fn(),
    requestScan: vi.fn(),
    queue: { kind: 'queue' },
  }
})

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
// スキャンの要否の判定・エラーの型・上限は本物を使う
vi.mock('@seiton/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@seiton/db')>()),
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  listOnePasswordSyncTargets: mocks.list,
  updateOnePasswordSyncTargetStatuses: mocks.update,
  deleteOnePasswordSyncTarget: mocks.remove,
}))
vi.mock('@seiton/queue', () => ({ getScanQueue: mocks.getScanQueue, requestScan: mocks.requestScan }))

import { OnePasswordSyncTargetError } from '@seiton/db'
import { GET, PATCH } from './route'
import { DELETE } from './[targetId]/route'

const URL = 'http://localhost/api/integrations/int-1/onepassword/sync-targets'
const ctx = { params: Promise.resolve({ id: 'int-1' }) }
const get = () => GET(new Request(URL) as unknown as NextRequest, ctx)
const patchRaw = (body: string) => PATCH(new Request(URL, { method: 'PATCH', body }) as unknown as NextRequest, ctx)
const patch = (updates: unknown = [{ id: 'target-1', status: 'approved' }]) => patchRaw(JSON.stringify({ updates }))
const remove = () =>
  DELETE(new Request(`${URL}/target-1`, { method: 'DELETE' }) as unknown as NextRequest, {
    params: Promise.resolve({ id: 'int-1', targetId: 'target-1' }),
  })

const scope = { integrationId: 'int-1', organizationId: 'org-1' }
const actor = { actorType: 'user', actorId: 'user-1' }
const APPROVED = [{ id: 'target-1', status: 'approved', previousStatus: 'pending' }]

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
  mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  mocks.update.mockResolvedValue(APPROVED)
  mocks.getScanQueue.mockResolvedValue(mocks.queue)
  mocks.requestScan.mockResolvedValue({ status: 'queued', scanLogId: 'log-1' })
})

describe('GET /api/integrations/[id]/onepassword/sync-targets', () => {
  it('表示に使う項目と警告だけを返す', async () => {
    const seen = new Date('2026-01-02T00:00:00.000Z')
    const shown = { id: 'target-1', vaultId: 'v', vaultName: 'Infra', itemId: 'i', itemTitle: 'Stripe', status: 'approved' }
    mocks.list.mockResolvedValue([
      {
        ...shown, organizationId: 'org-1', approvedByUserId: 'user-9',
        firstDetectedAt: seen, lastSeenAt: seen, lastTaggedAt: seen, missingSince: seen,
      },
    ])

    const res = await get()

    expect(await res.json()).toEqual({
      syncTargets: [{ ...shown, firstDetectedAt: seen.toISOString(), lastSeenAt: seen.toISOString(), warnings: { notFound: true, tagMissing: false } }],
    })
    expect(mocks.list).toHaveBeenCalledWith(scope)
  })
})

describe('PATCH /api/integrations/[id]/onepassword/sync-targets', () => {
  it('承認したら、反映するためのスキャンを始める', async () => {
    const res = await patch()

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ updated: APPROVED, scanQueued: true })
    expect(mocks.update).toHaveBeenCalledWith({ ...scope, updates: [{ id: 'target-1', status: 'approved' }], actor })
    expect(mocks.requestScan).toHaveBeenCalledExactlyOnceWith(mocks.queue, { ...scope, trigger: 'manual', triggeredBy: 'user-1' })
  })

  it('台帳に影響しない変更（候補の却下）では、スキャンを始めない', async () => {
    mocks.update.mockResolvedValue([{ id: 'target-1', status: 'dismissed', previousStatus: 'pending' }])

    expect(await (await patch()).json()).toMatchObject({ scanQueued: false })
    expect(mocks.requestScan).not.toHaveBeenCalled()
  })

  it.each([
    ['スキャンが実行中', () => mocks.requestScan.mockResolvedValue({ status: 'already_active' })],
    ['スキャンを始められない', () => mocks.requestScan.mockRejectedValue(new Error('boom'))],
    ['キューに接続できない', () => mocks.getScanQueue.mockRejectedValue(new Error('boom'))],
  ])('%sときも、変更は保存できたと返す', async (_, arrange) => {
    arrange()

    const res = await patch()

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ updated: APPROVED, scanQueued: false })
  })

  it.each([
    ['JSON ではない', '{'],
    ['0 件', JSON.stringify({ updates: [] })],
    ['知らない状態', JSON.stringify({ updates: [{ id: 'target-1', status: 'deleted' }] })],
    ['余分な項目', JSON.stringify({ updates: [{ id: 'target-1', status: 'approved' }], force: true })],
    ['多すぎる', JSON.stringify({ updates: Array.from({ length: 2001 }, (_, i) => ({ id: `t${i}`, status: 'approved' })) })],
  ])('変更内容が不正（%s）なら 400 を返す', async (_, body) => {
    expect((await patchRaw(body)).status).toBe(400)
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/integrations/[id]/onepassword/sync-targets/[targetId]', () => {
  it('同期対象を削除する', async () => {
    expect((await remove()).status).toBe(204)
    expect(mocks.remove).toHaveBeenCalledWith({ ...scope, targetId: 'target-1', actor })
  })
})

describe('権限とエラー', () => {
  it('member は一覧を見られるが、承認も削除もできない', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.list.mockResolvedValue([])

    expect((await get()).status).toBe(200)
    expect((await patch()).status).toBe(403)
    expect((await remove()).status).toBe(403)
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.remove).not.toHaveBeenCalled()
  })

  it.each([
    ['一覧', mocks.list, get, 'NOT_FOUND', 404],
    ['変更', mocks.update, patch, 'NOT_FOUND', 404],
    ['変更', mocks.update, patch, 'INVALID_TRANSITION', 409],
    ['変更', mocks.update, patch, 'APPROVED_LIMIT_EXCEEDED', 400],
    ['削除', mocks.remove, remove, 'NOT_FOUND', 404],
    ['削除', mocks.remove, remove, 'APPROVED_NOT_DELETABLE', 409],
  ] as const)('%sに失敗したら理由を返し、スキャンを始めない', async (_, service, call, code, status) => {
    service.mockRejectedValue(new OnePasswordSyncTargetError('理由', code))

    const res = await call()

    expect(res.status).toBe(status)
    expect(await res.json()).toMatchObject({ error: '理由' })
    expect(mocks.requestScan).not.toHaveBeenCalled()
  })
})
