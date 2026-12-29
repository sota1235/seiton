import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  sendInputRequest: vi.fn(),
  assertCanSendInputRequest: vi.fn(),
  declineInputRequest: vi.fn(),
  postMessage: vi.fn(),
  findSlackUserIdByEmail: vi.fn(),
  resolveSlackMember: vi.fn(),
  InputRequestError: class extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  },
}))
vi.mock('@seiton/db', () => ({
  db: { query: { users: { findFirst: mocks.userFindFirst } } },
  users: {},
  sendInputRequest: mocks.sendInputRequest,
  assertCanSendInputRequest: mocks.assertCanSendInputRequest,
  declineInputRequest: mocks.declineInputRequest,
  InputRequestError: mocks.InputRequestError,
}))
vi.mock('./slack', () => ({ getSlackClient: () => ({ chat: { postMessage: mocks.postMessage } }) }))
vi.mock('./slack-members', () => ({
  findSlackUserIdByEmail: mocks.findSlackUserIdByEmail,
  resolveSlackMember: mocks.resolveSlackMember,
}))

import { declineInput, forwardInputRequest, inputRequestErrorResponse, requestInput } from './input-request'

const base = { organizationId: 'org-1', locationId: 'loc-1' }
const message = {
  locationId: 'loc-1',
  identifier: 'STRIPE_KEY',
  path: 'org/repo',
  serviceName: 'GitHub',
  typeName: 'Repository',
  requesterName: '佐藤',
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('AUTH_URL', 'https://seiton.example.com')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // 実際のサービスと同じく、記録の途中で DM を送る
  mocks.sendInputRequest.mockImplementation(async ({ send }) => {
    await send(message)
    return { locationId: 'loc-1' }
  })
})

describe('requestInput', () => {
  const request = () =>
    requestInput({ ...base, requestedTo: 'user-2', actor: { actorType: 'user', actorId: 'user-1' } })

  beforeEach(() => {
    mocks.userFindFirst.mockResolvedValue({ email: 'suzuki@example.com' })
    mocks.findSlackUserIdByEmail.mockResolvedValue('U2')
  })

  it('選んだメンバーの Slack アカウントに DM を送る', async () => {
    expect(await request()).toEqual({ locationId: 'loc-1' })
    expect(mocks.findSlackUserIdByEmail).toHaveBeenCalledWith('suzuki@example.com')
    expect(mocks.postMessage).toHaveBeenCalledWith(expect.objectContaining({ channel: 'U2' }))
  })

  it('メンバーでなければ、Slack に問い合わせない', async () => {
    mocks.userFindFirst.mockResolvedValue(undefined)
    await expect(request()).rejects.toMatchObject({ code: 'TARGET_NOT_A_MEMBER' })
    expect(mocks.findSlackUserIdByEmail).not.toHaveBeenCalled()
  })

  it('1 時間の上限に達していれば、Slack に問い合わせずに 429 を返す', async () => {
    mocks.assertCanSendInputRequest.mockRejectedValue(new mocks.InputRequestError('上限', 'TOO_MANY_REQUESTS'))
    const err = await request().catch((e: unknown) => e)
    expect(inputRequestErrorResponse(err)?.status).toBe(429)
    expect(mocks.findSlackUserIdByEmail).not.toHaveBeenCalled()
  })

  it('Slack アカウントがなければ、依頼を記録せずに理由を伝える', async () => {
    mocks.findSlackUserIdByEmail.mockResolvedValue(null)
    await expect(request()).rejects.toMatchObject({ code: 'NO_SLACK_ACCOUNT' })
    expect(mocks.sendInputRequest).not.toHaveBeenCalled()
  })

  it.each([
    ['相手を調べられない', () => mocks.findSlackUserIdByEmail.mockRejectedValue(new Error('timeout'))],
    ['DM を送れない', () => mocks.postMessage.mockRejectedValue(new Error('timeout'))],
  ])('%sときは 502 にし、Slack のエラーの中身を画面に出さない', async (_label, arrange) => {
    arrange()
    const err = await request().catch((error: unknown) => error)
    const res = inputRequestErrorResponse(err)
    expect(res?.status).toBe(502)
    expect(await res?.text()).not.toContain('timeout')
  })
})

describe('forwardInputRequest', () => {
  const forward = () =>
    forwardInputRequest({ ...base, targetSlackUserId: 'U3', actor: { actorType: 'slack_user', actorId: 'user-2' } })

  it('1 時間の上限に達していれば、Slack に問い合わせない', async () => {
    mocks.assertCanSendInputRequest.mockRejectedValue(new mocks.InputRequestError('上限', 'TOO_MANY_REQUESTS'))
    await expect(forward()).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' })
    expect(mocks.resolveSlackMember).not.toHaveBeenCalled()
  })

  it('同じ組織のメンバーに、転送として送る', async () => {
    mocks.resolveSlackMember.mockResolvedValue({ userId: 'user-3', organizationId: 'org-1' })
    await forward()
    expect(mocks.sendInputRequest).toHaveBeenCalledWith(
      expect.objectContaining({ ...base, requestedTo: 'user-3', isForward: true }),
    )
    expect(mocks.postMessage).toHaveBeenCalledWith(expect.objectContaining({ channel: 'U3' }))
  })

  it.each([
    ['メンバーでない人', null],
    ['ほかの組織のメンバー', { userId: 'user-3', organizationId: 'org-2' }],
  ])('%sには送らない', async (_label, target) => {
    mocks.resolveSlackMember.mockResolvedValue(target)
    await expect(forward()).rejects.toMatchObject({ code: 'TARGET_NOT_A_MEMBER' })
    expect(mocks.postMessage).not.toHaveBeenCalled()
  })
})

describe('declineInput', () => {
  const decline = () => declineInput({ ...base, actor: { actorType: 'slack_user', actorId: 'user-2' } })

  beforeEach(() => {
    mocks.declineInputRequest.mockResolvedValue({
      identifier: '<!channel>',
      declinedByName: '鈴木',
      requesterEmail: 'sato@example.com',
    })
    mocks.findSlackUserIdByEmail.mockResolvedValue('U1')
  })

  it('依頼した人に知らせる。名前に含まれるメンションは無効にする', async () => {
    await decline()
    const { channel, text } = mocks.postMessage.mock.calls[0]![0]
    expect(channel).toBe('U1')
    expect(text).toContain('鈴木')
    expect(text).toContain('`&lt;!channel&gt;`')
    expect(text).toContain('https://seiton.example.com/inbox?tab=unlinked')
  })

  it('依頼した人が組織から外れていれば知らせない', async () => {
    mocks.declineInputRequest.mockResolvedValue({ identifier: 'KEY', declinedByName: '鈴木', requesterEmail: null })
    await decline()
    expect(mocks.postMessage).not.toHaveBeenCalled()
  })

  it('知らせられなくても、回答は受け付ける', async () => {
    mocks.postMessage.mockRejectedValue(new Error('timeout'))
    await expect(decline()).resolves.toBeUndefined()
  })
})
