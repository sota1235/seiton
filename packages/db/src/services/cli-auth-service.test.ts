import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  row: undefined as unknown,
  insertValues: vi.fn().mockResolvedValue(undefined),
  updateSet: vi.fn(),
  deleteWhere: vi.fn().mockResolvedValue(undefined),
  forUpdate: vi.fn(),
  assertCanIssueApiToken: vi.fn(),
  issueCliLogin: vi.fn(),
}))

vi.mock('../index', () => {
  const tx = {
    select: () => ({
      from: () => ({
        where: () => ({
          for: async (mode: string) => {
            mocks.forUpdate(mode)
            return mocks.row ? [mocks.row] : []
          },
        }),
      }),
    }),
    insert: () => ({ values: mocks.insertValues }),
    delete: () => ({ where: mocks.deleteWhere }),
    update: () => ({
      set: (values: unknown) => {
        mocks.updateSet(values)
        return { where: async () => {} }
      },
    }),
  }
  return {
    db: {
      query: { cliAuthCodes: { findFirst: async () => mocks.row } },
      transaction: (fn: (t: unknown) => Promise<unknown>) => fn(tx),
    },
  }
})
vi.mock('./api-token-service', () => ({ assertCanIssueApiToken: mocks.assertCanIssueApiToken }))
vi.mock('./cli-login-service', () => ({ issueCliLogin: mocks.issueCliLogin }))

import { CliAuthCodeError, createCliAuthCode, exchangeCliAuthCode } from './cli-auth-service'

// RFC 7636 Appendix B の例
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.assertCanIssueApiToken.mockResolvedValue(undefined)
})

describe('createCliAuthCode', () => {
  const params = {
    organizationId: 'org-1',
    name: 'laptop',
    scope: 'read' as const,
    expiresInDays: 90,
    actor: { actorType: 'user' as const, actorId: 'user-1' },
    codeChallenge: CHALLENGE,
  }

  it('コードはハッシュだけを 10 分の期限付きで保存し、トークンは作らない', async () => {
    const code = await createCliAuthCode(params)

    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const values = mocks.insertValues.mock.calls[0]![0]
    expect(values).toMatchObject({
      organizationId: 'org-1',
      userId: 'user-1',
      codeHash: createHash('sha256').update(code).digest('hex'),
      codeChallenge: CHALLENGE,
      tokenName: 'laptop',
      tokenScope: 'read',
      tokenExpiresInDays: 90,
    })
    expect(JSON.stringify(values)).not.toContain(code)
    expect(values.expiresAt.getTime() - values.createdAt.getTime()).toBe(600_000)
    expect(mocks.issueCliLogin).not.toHaveBeenCalled()
  })

  it('トークンの上限に達していればコードを発行しない', async () => {
    mocks.assertCanIssueApiToken.mockRejectedValue(new Error('limit'))

    await expect(createCliAuthCode(params)).rejects.toThrow('limit')
    expect(mocks.insertValues).not.toHaveBeenCalled()
  })
})

describe('exchangeCliAuthCode', () => {
  const row = {
    id: 'code-1',
    organizationId: 'org-1',
    userId: 'user-1',
    codeChallenge: CHALLENGE,
    tokenName: 'laptop',
    tokenScope: 'write',
    tokenExpiresInDays: 30,
    expiresAt: new Date(Date.now() + 60_000),
    consumedAt: null,
  }

  it('コードを消費し、承認された内容のトークンを発行する', async () => {
    mocks.row = row
    mocks.issueCliLogin.mockResolvedValue({ accessToken: 'v' })

    await expect(exchangeCliAuthCode({ code: 'c', codeVerifier: VERIFIER })).resolves.toEqual({ accessToken: 'v' })
    expect(mocks.forUpdate).toHaveBeenCalledWith('update')
    expect(mocks.updateSet).toHaveBeenCalledWith({ consumedAt: expect.any(Date) })
    expect(mocks.issueCliLogin.mock.calls[0]![1]).toEqual({
      organizationId: 'org-1',
      name: 'laptop',
      scope: 'write',
      expiresInDays: 30,
      actor: { actorType: 'user', actorId: 'user-1' },
    })
  })

  it.each([
    ['存在しない', undefined, VERIFIER],
    ['使用済み', { ...row, consumedAt: new Date() }, VERIFIER],
    ['期限切れ', { ...row, expiresAt: new Date(Date.now() - 1) }, VERIFIER],
    ['code_verifier が一致しない', row, 'x'.repeat(43)],
  ])('%s場合は交換できない', async (_label, found, codeVerifier) => {
    mocks.row = found

    await expect(exchangeCliAuthCode({ code: 'c', codeVerifier })).rejects.toBeInstanceOf(CliAuthCodeError)
    expect(mocks.issueCliLogin).not.toHaveBeenCalled()
    expect(mocks.updateSet).not.toHaveBeenCalled()
  })

  it('存在しないコードでは行ロックを取らない', async () => {
    mocks.row = undefined

    await expect(exchangeCliAuthCode({ code: 'c', codeVerifier: VERIFIER })).rejects.toBeInstanceOf(CliAuthCodeError)
    expect(mocks.forUpdate).not.toHaveBeenCalled()
  })
})
