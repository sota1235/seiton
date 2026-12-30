import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findIssueIntegration: vi.fn(),
  findActiveIssueLink: vi.fn(),
  getIssueTasksForSubject: vi.fn(),
  getIssueLabelsForSubject: vi.fn(),
  beginIssueLink: vi.fn(),
  completeIssueLink: vi.fn(),
  discardCreatingIssueLink: vi.fn(),
  readGitHubIssuesCredential: vi.fn(),
  openIssueRepository: vi.fn(),
  createGitHubIssue: vi.fn(),
  findGitHubIssueByMarker: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  findIssueIntegration: mocks.findIssueIntegration,
  findActiveIssueLink: mocks.findActiveIssueLink,
  getIssueTasksForSubject: mocks.getIssueTasksForSubject,
  getIssueLabelsForSubject: mocks.getIssueLabelsForSubject,
  beginIssueLink: mocks.beginIssueLink,
  completeIssueLink: mocks.completeIssueLink,
  discardCreatingIssueLink: mocks.discardCreatingIssueLink,
  toIssueLinkSummary: (row: { externalId: string | null }) =>
    row.externalId ? { id: 'link', number: row.externalId } : null,
}))
vi.mock('@seiton/credentials-db/reader', () => ({ readGitHubIssuesCredential: mocks.readGitHubIssuesCredential }))
vi.mock('@seiton/github-issues', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@seiton/github-issues')>()),
  openIssueRepository: mocks.openIssueRepository,
  createGitHubIssue: mocks.createGitHubIssue,
  findGitHubIssueByMarker: mocks.findGitHubIssueByMarker,
}))

import { createIssueForSubject } from './create-issue'
import { GitHubIssuesError } from '@seiton/github-issues'

const NOW = new Date('2026-12-27T12:00:00Z')
const issue = { number: 12, nodeId: 'I_12', url: 'u', updatedAt: NOW }
const creating = (minutesAgo: number) => ({
  id: 'old-link',
  externalId: null,
  externalContainer: 'my-org/old-repo',
  createdAt: new Date(NOW.getTime() - minutesAgo * 60_000),
})

const create = () =>
  createIssueForSubject({
    organizationId: 'org-1',
    subject: { type: 'credential', id: 'cred-1' },
    actor: { actorType: 'user', actorId: 'user-1' },
  })

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.stubEnv('AUTH_URL', 'https://seiton.example.com/')
  mocks.findIssueIntegration.mockResolvedValue({ id: 'int-1', config: { issueRepository: 'my-org/tasks' } })
  mocks.readGitHubIssuesCredential.mockResolvedValue({ type: 'github_issues' })
  mocks.findActiveIssueLink.mockResolvedValue(undefined)
  mocks.getIssueTasksForSubject.mockResolvedValue([
    { taskType: 'revoke_pending', credentialId: 'cred-1', credentialName: 'n', serviceName: 's', keyTypeName: 'k' },
  ])
  mocks.getIssueLabelsForSubject.mockResolvedValue(['security'])
  mocks.openIssueRepository.mockResolvedValue({ fullName: 'my-org/tasks' })
  mocks.beginIssueLink.mockResolvedValue({ id: 'new-link' })
  mocks.createGitHubIssue.mockResolvedValue(issue)
  mocks.completeIssueLink.mockResolvedValue({ externalId: '12' })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('createIssueForSubject', () => {
  it('行を入れてから Issue を作り、結果を保存する', async () => {
    expect(await create()).toMatchObject({ number: '12' })
    expect(mocks.beginIssueLink.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.createGitHubIssue.mock.invocationCallOrder[0]!,
    )
    expect(mocks.createGitHubIssue.mock.calls[0]?.[1].body).toContain('seiton-issue-link:new-link')
    expect(mocks.createGitHubIssue.mock.calls[0]?.[1].labels).toEqual(['security'])
    expect(mocks.completeIssueLink).toHaveBeenCalledWith(expect.objectContaining({ linkId: 'new-link', issue }))
  })

  it('作成中に切断されたら、紐付いたことにせず理由を伝える', async () => {
    mocks.completeIssueLink.mockResolvedValue({ externalId: '12', endedAt: NOW })
    await expect(create()).rejects.toMatchObject({
      message: expect.stringContaining('Issue #12 は作成されましたが'),
      code: 'NOT_CONNECTED',
    })
  })

  it.each([
    ['接続', () => mocks.findIssueIntegration.mockResolvedValue(undefined)],
    ['認証情報', () => mocks.readGitHubIssuesCredential.mockResolvedValue(null)],
  ])('%sがなければ、接続全体の問題として伝える', async (_, arrange) => {
    arrange()
    await expect(create()).rejects.toMatchObject({ code: 'NOT_CONNECTED' })
    expect(mocks.beginIssueLink).not.toHaveBeenCalled()
  })

  it('すでに紐付いていれば、作らずにその Issue を返す', async () => {
    mocks.findActiveIssueLink.mockResolvedValue({ externalId: '7' })
    expect(await create()).toMatchObject({ number: '7' })
    expect(mocks.createGitHubIssue).not.toHaveBeenCalled()
  })

  it('タスクが残っていなければ作らない', async () => {
    mocks.getIssueTasksForSubject.mockResolvedValue([])
    await expect(create()).rejects.toThrow('対応が必要なタスクはもうありません')
    expect(mocks.openIssueRepository).not.toHaveBeenCalled()
  })

  it('リポジトリの条件を確かめられなければ、行も Issue も作らない', async () => {
    mocks.openIssueRepository.mockRejectedValue(new GitHubIssuesError('公開', 'INVALID_CONNECTION'))
    await expect(create()).rejects.toThrow('公開')
    expect(mocks.beginIssueLink).not.toHaveBeenCalled()
    expect(mocks.createGitHubIssue).not.toHaveBeenCalled()
  })

  it.each([
    ['REJECTED', 1],
    ['UNKNOWN_RESULT', 0],
  ] as const)('作成の失敗が %s のとき、行を消すのは %d 回', async (code, times) => {
    mocks.createGitHubIssue.mockRejectedValue(new GitHubIssuesError('x', code))
    await expect(create()).rejects.toMatchObject({ code })
    expect(mocks.discardCreatingIssueLink).toHaveBeenCalledTimes(times)
  })

  describe('前回の作成の成否が分からないとき', () => {
    it('作成したときのリポジトリを探し、見つかれば引き取る', async () => {
      mocks.findActiveIssueLink.mockResolvedValue(creating(1))
      mocks.findGitHubIssueByMarker.mockResolvedValue(issue)
      await create()
      expect(mocks.findGitHubIssueByMarker.mock.calls[0]?.[1]).toBe('my-org/old-repo')
      expect(mocks.completeIssueLink).toHaveBeenCalledWith(expect.objectContaining({ linkId: 'old-link' }))
      expect(mocks.createGitHubIssue).not.toHaveBeenCalled()
    })

    it('10 分以内で見つからなければ、作り直さずに待ってもらう', async () => {
      mocks.findActiveIssueLink.mockResolvedValue(creating(9))
      mocks.findGitHubIssueByMarker.mockResolvedValue(null)
      await expect(create()).rejects.toThrow('10 分ほど')
      expect(mocks.discardCreatingIssueLink).not.toHaveBeenCalled()
      expect(mocks.createGitHubIssue).not.toHaveBeenCalled()
    })

    it('10 分たっても見つからなければ、行を消して作り直す', async () => {
      mocks.findActiveIssueLink.mockResolvedValue(creating(11))
      mocks.findGitHubIssueByMarker.mockResolvedValue(null)
      await create()
      expect(mocks.discardCreatingIssueLink).toHaveBeenCalledWith('org-1', 'old-link')
      expect(mocks.createGitHubIssue).toHaveBeenCalledTimes(1)
    })

    it('GitHub を調べられなければ、行を残す', async () => {
      mocks.findActiveIssueLink.mockResolvedValue(creating(11))
      mocks.findGitHubIssueByMarker.mockRejectedValue(new GitHubIssuesError('x', 'UNAVAILABLE'))
      await expect(create()).rejects.toMatchObject({ code: 'UNAVAILABLE' })
      expect(mocks.discardCreatingIssueLink).not.toHaveBeenCalled()
    })
  })
})
