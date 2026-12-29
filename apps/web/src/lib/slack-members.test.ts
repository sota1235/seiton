import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  authTest: vi.fn(),
  usersInfo: vi.fn(),
  lookupByEmail: vi.fn(),
  findActiveUserByEmail: vi.fn(),
}))
vi.mock('@slack/web-api', () => ({
  ErrorCode: { PlatformError: 'slack_webapi_platform_error' },
  WebClient: function WebClient() {
    return { auth: { test: mocks.authTest }, users: { info: mocks.usersInfo, lookupByEmail: mocks.lookupByEmail } }
  },
}))
vi.mock('@seiton/db', () => ({ findActiveUserByEmail: mocks.findActiveUserByEmail }))

import { findSlackUserIdByEmail, resolveSlackMember } from './slack-members'

const slackError = (error: string) => ({ code: 'slack_webapi_platform_error', data: { error } })
const slackUser = (overrides: Record<string, unknown> = {}) => ({
  user: { id: 'U1', team_id: 'T1', profile: { email: 'taro@example.com' }, ...overrides },
})

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SLACK_BOT_TOKEN', 'xoxb-test')
  mocks.authTest.mockResolvedValue({ team_id: 'T1' })
  mocks.usersInfo.mockResolvedValue(slackUser())
  mocks.findActiveUserByEmail.mockResolvedValue({ id: 'user-1', organizationId: 'org-1' })
})

describe('resolveSlackMember', () => {
  it('メールアドレスが一致する在籍中のメンバーと、その組織を返す', async () => {
    expect(await resolveSlackMember('U1')).toEqual({ userId: 'user-1', organizationId: 'org-1' })
    expect(mocks.usersInfo).toHaveBeenCalledWith({ user: 'U1' })
    expect(mocks.findActiveUserByEmail).toHaveBeenCalledWith('taro@example.com')
  })

  it('一致する在籍中のメンバーがいなければ null', async () => {
    mocks.findActiveUserByEmail.mockResolvedValue(null)
    expect(await resolveSlackMember('U1')).toBeNull()
  })

  it.each([
    ['ほかのワークスペースの人', { team_id: 'T2' }],
    ['ゲスト', { is_restricted: true }],
    ['1 つのチャンネルだけのゲスト', { is_ultra_restricted: true }],
    ['退職者', { deleted: true }],
    ['bot', { is_bot: true }],
  ])('%sは、メールアドレスが一致してもメンバーとして扱わない', async (_label, overrides) => {
    mocks.usersInfo.mockResolvedValue(slackUser(overrides))
    expect(await resolveSlackMember('U1')).toBeNull()
    expect(mocks.findActiveUserByEmail).not.toHaveBeenCalled()
  })

  it('Enterprise Grid で、App のワークスペースに入っている人はメンバーとして扱う', async () => {
    mocks.usersInfo.mockResolvedValue(slackUser({ team_id: 'T2', enterprise_user: { teams: ['T3', 'T1'] } }))
    expect(await resolveSlackMember('U1')).toEqual({ userId: 'user-1', organizationId: 'org-1' })
  })

  it('Slack にいないユーザーは null', async () => {
    mocks.usersInfo.mockRejectedValue(slackError('user_not_found'))
    expect(await resolveSlackMember('U1')).toBeNull()
  })

  it.each([
    ['権限が足りない', () => mocks.usersInfo.mockRejectedValue(slackError('missing_scope'))],
    ['メールアドレスが返らない', () => mocks.usersInfo.mockResolvedValue(slackUser({ profile: {} }))],
  ])('%sときは、メンバーでないことにせず例外を投げる', async (_label, arrange) => {
    arrange()
    await expect(resolveSlackMember('U1')).rejects.toBeDefined()
  })
})

describe('findSlackUserIdByEmail', () => {
  it('Slack のユーザーの ID を返す', async () => {
    mocks.lookupByEmail.mockResolvedValue(slackUser())
    expect(await findSlackUserIdByEmail('taro@example.com')).toBe('U1')
    expect(mocks.lookupByEmail).toHaveBeenCalledWith({ email: 'taro@example.com' })
  })

  it('ゲストには送らない', async () => {
    mocks.lookupByEmail.mockResolvedValue(slackUser({ is_restricted: true }))
    expect(await findSlackUserIdByEmail('taro@example.com')).toBeNull()
  })

  it('いなければ null、確かめられなければ例外にする', async () => {
    mocks.lookupByEmail.mockRejectedValueOnce(slackError('users_not_found'))
    expect(await findSlackUserIdByEmail('taro@example.com')).toBeNull()
    mocks.lookupByEmail.mockRejectedValueOnce(slackError('missing_scope'))
    await expect(findSlackUserIdByEmail('taro@example.com')).rejects.toBeDefined()
  })
})
