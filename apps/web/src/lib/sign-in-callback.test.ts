import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ resolveSignIn: vi.fn() }))

vi.mock('@seiton/db', () => ({ resolveSignIn: mocks.resolveSignIn }))

import { handleSignIn, isOrganizationCreator, NO_ORGANIZATION_URL } from './sign-in-callback'

const valid = {
  user: { email: 'user@example.com', name: 'User' },
  account: { provider: 'google' },
  profile: { email_verified: true },
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.resolveSignIn.mockResolvedValue('existing_user')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('handleSignIn', () => {
  it.each([
    ['email_verified が false', { ...valid, profile: { email_verified: false } }],
    ['email_verified が未定義', { ...valid, profile: {} }],
    ['profile がない', { ...valid, profile: undefined }],
    ['google 以外の provider', { ...valid, account: { provider: 'github' } }],
    ['account がない', { ...valid, account: null }],
    ['email がない', { ...valid, user: { email: null, name: 'User' } }],
  ])('%s なら、組織を判定せずに拒否する', async (_, args) => {
    expect(await handleSignIn(args)).toBe(false)
    expect(mocks.resolveSignIn).not.toHaveBeenCalled()
  })

  it.each(['existing_user', 'joined', 'organization_created'])('%s なら許可する', async (resolution) => {
    mocks.resolveSignIn.mockResolvedValue(resolution)
    expect(await handleSignIn(valid)).toBe(true)
  })

  it('入れる組織がなければ、理由を出すログイン画面へ戻す', async () => {
    mocks.resolveSignIn.mockResolvedValue('not_allowed')
    expect(await handleSignIn(valid)).toBe(NO_ORGANIZATION_URL)
  })

  it('組織を作れる人かどうかを渡す', async () => {
    vi.stubEnv('SEITON_ORG_CREATORS', 'user@example.com')
    await handleSignIn(valid)
    expect(mocks.resolveSignIn).toHaveBeenCalledWith({
      email: 'user@example.com',
      name: 'User',
      canCreateOrganization: true,
    })
  })

  it('判定に失敗したら拒否する', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.resolveSignIn.mockRejectedValue(new Error('db down'))
    expect(await handleSignIn(valid)).toBe(false)
  })
})

describe('isOrganizationCreator', () => {
  it.each([
    [undefined, false],
    ['', false],
    ['other@example.com', false],
    ['example.com', false],
    ['other@example.com, User@Example.com', true],
  ])('SEITON_ORG_CREATORS が %s なら %s', (value, expected) => {
    vi.stubEnv('SEITON_ORG_CREATORS', value)
    expect(isOrganizationCreator('user@example.com')).toBe(expected)
  })
})
