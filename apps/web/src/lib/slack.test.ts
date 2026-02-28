import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  lookupByEmail: vi.fn(),
  WebClient: vi.fn(),
}))

vi.mock('@slack/web-api', () => ({
  WebClient: mocks.WebClient,
}))

const originalEnv = process.env

describe('lookupSlackUserByEmail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, SLACK_BOT_TOKEN: 'xoxb-test-token' }
    mocks.WebClient.mockImplementation(function () {
      return { users: { lookupByEmail: mocks.lookupByEmail } }
    })
    // Reset module cache to get fresh client
    vi.resetModules()
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('メールアドレスから Slack User ID を返す', async () => {
    mocks.lookupByEmail.mockResolvedValue({ user: { id: 'U12345' } })

    const { lookupSlackUserByEmail } = await import('./slack')
    const result = await lookupSlackUserByEmail('user@example.com')

    expect(result).toBe('U12345')
    expect(mocks.lookupByEmail).toHaveBeenCalledWith({ email: 'user@example.com' })
  })

  it('ユーザーが見つからない場合 null を返す', async () => {
    mocks.lookupByEmail.mockRejectedValue(new Error('users_not_found'))

    const { lookupSlackUserByEmail } = await import('./slack')
    const result = await lookupSlackUserByEmail('unknown@example.com')

    expect(result).toBe(null)
  })
})
