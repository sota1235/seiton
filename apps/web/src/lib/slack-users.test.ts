import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findUserBySlackUserId: vi.fn(),
  linkSlackUserByEmail: vi.fn(),
  usersInfo: vi.fn(),
  getSlackClient: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  findUserBySlackUserId: mocks.findUserBySlackUserId,
  linkSlackUserByEmail: mocks.linkSlackUserByEmail,
}))

vi.mock('./slack', () => ({ getSlackClient: mocks.getSlackClient }))

import { resolveSlackUser } from './slack-users'

const SLACK_USER_ID = 'U012ABCDEF'
const params = { organizationId: 'org-1', slackUserId: SLACK_USER_ID }

/** Slack の users.info が返す、対応付けできるユーザー */
function slackUser(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    user: {
      id: SLACK_USER_ID,
      team_id: 'T012ABCDEF',
      deleted: false,
      is_bot: false,
      is_email_confirmed: true,
      profile: { email: 'alice@example.com' },
      ...overrides,
    },
  }
}

describe('resolveSlackUser', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findUserBySlackUserId.mockResolvedValue(null)
    mocks.linkSlackUserByEmail.mockResolvedValue({ id: 'user-1' })
    mocks.getSlackClient.mockReturnValue({ users: { info: mocks.usersInfo } })
    mocks.usersInfo.mockResolvedValue(slackUser())
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('すでに対応付いている場合', () => {
    it('そのユーザーを返し、Slack には問い合わせない', async () => {
      mocks.findUserBySlackUserId.mockResolvedValue({ id: 'user-9' })

      expect(await resolveSlackUser(params)).toEqual({ id: 'user-9' })
      expect(mocks.findUserBySlackUserId).toHaveBeenCalledWith('org-1', SLACK_USER_ID)
      expect(mocks.getSlackClient).not.toHaveBeenCalled()
      expect(mocks.linkSlackUserByEmail).not.toHaveBeenCalled()
    })
  })

  describe('まだ対応付いていない場合', () => {
    it('Slack の確認済みメールアドレスで、同じ組織のユーザーに対応付ける', async () => {
      expect(await resolveSlackUser(params)).toEqual({ id: 'user-1' })

      expect(mocks.usersInfo).toHaveBeenCalledWith({ user: SLACK_USER_ID })
      expect(mocks.linkSlackUserByEmail).toHaveBeenCalledTimes(1)
      expect(mocks.linkSlackUserByEmail).toHaveBeenCalledWith({
        organizationId: 'org-1',
        email: 'alice@example.com',
        slackUserId: SLACK_USER_ID,
      })
    })

    it('メールアドレスが一致する seiton ユーザーがいなければ null を返す', async () => {
      mocks.linkSlackUserByEmail.mockResolvedValue(null)

      expect(await resolveSlackUser(params)).toBeNull()
    })

    it('対応付けは呼び出された組織に対してだけ行う', async () => {
      await resolveSlackUser({ organizationId: 'org-2', slackUserId: SLACK_USER_ID })

      expect(mocks.findUserBySlackUserId).toHaveBeenCalledWith('org-2', SLACK_USER_ID)
      expect(mocks.linkSlackUserByEmail).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: 'org-2' }),
      )
    })
  })

  describe('対応付けないプロフィール', () => {
    it.each([
      ['メールアドレスが未確認', { is_email_confirmed: false }],
      ['メールアドレスの確認状態が分からない', { is_email_confirmed: undefined }],
      ['削除済みのアカウント', { deleted: true }],
      ['bot', { is_bot: true }],
      ['他ワークスペースのユーザー（Slack コネクト）', { is_stranger: true }],
      ['メールアドレスが無い（users:read.email スコープが無い場合など）', { profile: {} }],
      ['プロフィール自体が無い', { profile: undefined }],
      ['メールアドレスが空文字', { profile: { email: '' } }],
      ['メールアドレスが文字列でない', { profile: { email: { value: 'alice@example.com' } } }],
      ['メールアドレスが DB の上限（254 文字）を超える', { profile: { email: `${'a'.repeat(250)}@example.com` } }],
      ['問い合わせたのとは別のユーザーが返ってきた', { id: 'U999OTHER9' }],
    ])('%s場合は対応付けず null を返す', async (_label, overrides) => {
      mocks.usersInfo.mockResolvedValue(slackUser(overrides))

      expect(await resolveSlackUser(params)).toBeNull()
      expect(mocks.linkSlackUserByEmail).not.toHaveBeenCalled()
    })

    it('ユーザーが返ってこなかった場合は null を返す', async () => {
      mocks.usersInfo.mockResolvedValue({ ok: true })

      expect(await resolveSlackUser(params)).toBeNull()
      expect(mocks.linkSlackUserByEmail).not.toHaveBeenCalled()
    })

    it('メールアドレスが無い場合は、スコープ不足に気づけるようログに残す', async () => {
      mocks.usersInfo.mockResolvedValue(slackUser({ profile: {} }))

      await resolveSlackUser(params)

      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('users:read.email'))
    })
  })

  describe('Slack に問い合わせできない場合', () => {
    it('Slack API がエラーを返しても例外にせず null を返す（回答そのものは止めない）', async () => {
      mocks.usersInfo.mockRejectedValue(new Error('An API error occurred: user_not_found'))

      expect(await resolveSlackUser(params)).toBeNull()
      expect(mocks.linkSlackUserByEmail).not.toHaveBeenCalled()
      expect(console.error).toHaveBeenCalled()
    })

    it('SLACK_BOT_TOKEN が未設定でも例外にせず null を返す', async () => {
      mocks.getSlackClient.mockImplementation(() => {
        throw new Error('SLACK_BOT_TOKEN is not set')
      })

      expect(await resolveSlackUser(params)).toBeNull()
      expect(mocks.linkSlackUserByEmail).not.toHaveBeenCalled()
    })
  })

  describe('DB の失敗', () => {
    it('対応付けの検索に失敗した場合は例外を伝播する（操作者なしで登録を進めない）', async () => {
      mocks.findUserBySlackUserId.mockRejectedValue(new Error('connection refused'))

      await expect(resolveSlackUser(params)).rejects.toThrow('connection refused')
      expect(mocks.getSlackClient).not.toHaveBeenCalled()
    })

    it('対応付けの書き込みに失敗した場合も例外を伝播する', async () => {
      mocks.linkSlackUserByEmail.mockRejectedValue(new Error('deadlock detected'))

      await expect(resolveSlackUser(params)).rejects.toThrow('deadlock detected')
    })
  })
})
