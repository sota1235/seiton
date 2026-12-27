import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  apiTokens,
  auditLogs,
  authenticateApiToken,
  db,
  listApiTokens,
  organizations,
  refreshCliLogin,
  revokeApiToken,
  revokeCliLogin,
  users,
} from '../index'
import { issueCliLogin } from './cli-login-service'

const DAY_MS = 86_400_000

async function setup({ expiresInDays = 90 } = {}) {
  const [organizationId, userId, adminId] = [createId(), createId(), createId()]
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  await db.insert(users).values([
    { id: userId, organizationId, email: `${userId}@example.com`, name: 'member', role: 'member' },
    { id: adminId, organizationId, email: `${adminId}@example.com`, name: 'admin', role: 'admin' },
  ])
  const actor = { actorType: 'user' as const, actorId: userId }
  const login = await db.transaction((tx) =>
    issueCliLogin(tx, { organizationId, name: 'laptop', scope: 'read', expiresInDays, actor }),
  )
  const id = login.token.id
  return {
    organizationId,
    userId,
    adminId,
    login,
    row: async () => (await db.query.apiTokens.findFirst({ where: eq(apiTokens.id, id) }))!,
    update: (values: Partial<typeof apiTokens.$inferInsert>) =>
      db.update(apiTokens).set(values).where(eq(apiTokens.id, id)),
    revokeLogs: () =>
      db.query.auditLogs.findMany({ where: and(eq(auditLogs.resourceId, id), eq(auditLogs.action, 'api_token.revoke')) }),
  }
}

/** 試行 ID を省くと、やり直しではない新しい更新になる */
const refresh = (refreshToken: string, attemptId: string = createId()) => refreshCliLogin(refreshToken, attemptId)

async function refreshed(refreshToken: string, attemptId?: string) {
  const result = await refresh(refreshToken, attemptId)
  if (!result.ok) throw new Error(result.code)
  return result.login
}

const daysFromNow = (date: Date) => Math.round((date.getTime() - Date.now()) / DAY_MS)

describe('CLI のログイン（実 DB）', () => {
  it('1 時間のアクセストークンと、30 日使わなければ切れるログインを作り、値は保存しない', async () => {
    const { login, row, organizationId, userId } = await setup()

    expect(login.expiresIn).toBe(3600)
    const saved = await row()
    expect(daysFromNow(saved.expiresAt)).toBe(30)
    expect(daysFromNow(saved.maxExpiresAt!)).toBe(90)
    for (const value of [login.accessToken, login.refreshToken]) expect(JSON.stringify(saved)).not.toContain(value)
    await expect(authenticateApiToken(login.accessToken)).resolves.toMatchObject({ ok: true, token: { userId } })
    await expect(authenticateApiToken(login.refreshToken)).resolves.toEqual({ ok: false, code: 'TOKEN_INVALID' })
    const [listed] = await listApiTokens({ organizationId })
    expect(listed).toMatchObject({ kind: 'cli', name: 'laptop' })
    expect(Object.keys(listed!).filter((key) => key.endsWith('Hash'))).toEqual([])
  })

  it('更新すると新しい組に入れ替わり、前のアクセストークンは使えなくなる', async () => {
    const { login, row } = await setup()
    const next = await refreshed(login.refreshToken)

    expect(next.token.id).toBe(login.token.id)
    await expect(authenticateApiToken(login.accessToken)).resolves.toEqual({ ok: false, code: 'TOKEN_INVALID' })
    await expect(authenticateApiToken(next.accessToken)).resolves.toMatchObject({ ok: true })
    expect((await refreshed(next.refreshToken)).accessToken).not.toBe(next.accessToken)
    expect((await row()).revokedAt).toBeNull()
  })

  it('使い続けても、承認時に選んだ期限より先には延びない', async () => {
    const { login, row, update } = await setup()
    const maxExpiresAt = new Date(Date.now() + 10 * 60_000)
    await update({ maxExpiresAt })

    const next = await refreshed(login.refreshToken)

    expect(next.expiresIn).toBeLessThanOrEqual(600)
    expect(await row()).toMatchObject({ expiresAt: maxExpiresAt, accessExpiresAt: maxExpiresAt })
  })

  it('使用済みの値が使われたら、ログインごと失効して理由を残す', async () => {
    const { login, row, revokeLogs } = await setup()
    const next = await refreshed(login.refreshToken)
    await authenticateApiToken(next.accessToken)

    await expect(refresh(login.refreshToken)).resolves.toEqual({ ok: false, code: 'TOKEN_REUSED' })

    expect(await row()).toMatchObject({ revokedAt: expect.any(Date), revokedReason: 'refresh_token_reuse' })
    await expect(authenticateApiToken(next.accessToken)).resolves.toEqual({ ok: false, code: 'TOKEN_REVOKED' })
    await expect(refresh(next.refreshToken)).resolves.toEqual({ ok: false, code: 'TOKEN_REUSED' })
    expect(await revokeLogs()).toMatchObject([{ actorType: 'system', actorId: null }])
  })

  it('2 つ以上前の値なら、更新の直後でも失効する', async () => {
    const { login, row } = await setup()
    await refreshed((await refreshed(login.refreshToken)).refreshToken)
    await expect(refresh(login.refreshToken)).resolves.toEqual({ ok: false, code: 'TOKEN_REUSED' })
    expect((await row()).revokedAt).not.toBeNull()
  })

  it('同じ試行のやり直しなら、次の値が使われるまで同じ組を返す', async () => {
    const { login, row, update } = await setup()
    const lost = await refreshed(login.refreshToken, 'attempt')
    await update({ accessExpiresAt: new Date(Date.now() - 1) })

    await expect(refreshed(login.refreshToken, 'attempt')).resolves.toMatchObject({
      accessToken: lost.accessToken,
      refreshToken: lost.refreshToken,
      expiresIn: 3600,
    })
    await expect(authenticateApiToken(lost.accessToken)).resolves.toMatchObject({ ok: true })
    expect(JSON.stringify(await row())).not.toContain(lost.refreshToken.slice(-43))
  })

  it('次の値が使われたあとに遅れて届いた、同じ試行のリクエストは、拒否するだけで失効しない', async () => {
    const { login, row } = await setup()
    const next = await refreshed(login.refreshToken, 'attempt')
    await authenticateApiToken(next.accessToken)

    await expect(refresh(login.refreshToken, 'attempt')).resolves.toEqual({ ok: false, code: 'TOKEN_INVALID' })

    expect((await row()).revokedAt).toBeNull()
    await expect(authenticateApiToken(next.accessToken)).resolves.toMatchObject({ ok: true })
    await refreshed(next.refreshToken)
  })

  it('同じ試行が同時に届いても、どれも同じ組を受け取る', async () => {
    const { login } = await setup()
    const results = await Promise.all(Array.from({ length: 5 }, () => refreshed(login.refreshToken, 'attempt')))
    expect(new Set(results.map(({ refreshToken }) => refreshToken)).size).toBe(1)
    await refreshed(results[0]!.refreshToken)
  })

  it('盗んだ人が先に更新しても、持ち主が次に更新した時点で失効する', async () => {
    const { login, row } = await setup()
    const thief = await refreshed(login.refreshToken)

    // 盗んだ人がまだトークンを使わず、持ち主のやり直しに見える間でも見分ける
    await expect(refresh(login.refreshToken)).resolves.toEqual({ ok: false, code: 'TOKEN_REUSED' })

    expect((await row()).revokedReason).toBe('refresh_token_reuse')
    await expect(authenticateApiToken(thief.accessToken)).resolves.toEqual({ ok: false, code: 'TOKEN_REVOKED' })
  })

  it('期限が切れたログインや、組織から外れた人のログインは更新できない', async () => {
    const expired = await setup()
    await expired.update({ expiresAt: new Date(Date.now() - 1) })
    await expect(refresh(expired.login.refreshToken)).resolves.toEqual({ ok: false, code: 'TOKEN_EXPIRED' })

    const removed = await setup()
    await db.update(users).set({ removedAt: new Date() }).where(eq(users.id, removed.userId))
    await expect(refresh(removed.login.refreshToken)).resolves.toEqual({ ok: false, code: 'TOKEN_INVALID' })
  })

  it.each(['member', 'admin'] as const)('%s が失効すると、アクセストークンも更新も使えなくなる', async (role) => {
    const { login, organizationId, userId, adminId } = await setup()
    const actor = { actorType: 'user' as const, actorId: role === 'admin' ? adminId : userId }
    await revokeApiToken({ tokenId: login.token.id, organizationId, requesterRole: role, actor })

    await expect(authenticateApiToken(login.accessToken)).resolves.toEqual({ ok: false, code: 'TOKEN_REVOKED' })
    await expect(refresh(login.refreshToken)).resolves.toEqual({ ok: false, code: 'TOKEN_REVOKED' })
  })

  it('ログアウトは古い値しか持っていなくても失効でき、繰り返しても記録は 1 件だけ', async () => {
    const { login, row, userId, revokeLogs } = await setup()
    await refreshed(login.refreshToken)
    await revokeCliLogin(login.refreshToken)
    await revokeCliLogin(login.refreshToken)

    expect(await row()).toMatchObject({ revokedAt: expect.any(Date), revokedReason: null })
    expect(await revokeLogs()).toMatchObject([{ actorType: 'api_token', actorId: userId, apiTokenId: login.token.id }])
  })

  it('でたらめな値は、何も変えずに拒否する', async () => {
    const { login, row } = await setup()
    // 変わらない部分が違えば、ほかのログインを失効させられない
    const forged = `seiton_rt_${'x'.repeat(43)}${login.refreshToken.slice(-43)}`
    for (const value of ['', 'seiton_rt_short', login.accessToken, forged]) {
      await expect(refresh(value)).resolves.toEqual({ ok: false, code: 'TOKEN_INVALID' })
      await revokeCliLogin(value)
    }
    expect((await row()).revokedAt).toBeNull()
  })
})
