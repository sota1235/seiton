import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GitHubIssuesError } from '@seiton/github-issues'

const mocks = vi.hoisted(() => ({ openIssueRepository: vi.fn() }))

vi.mock('@seiton/github-issues', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@seiton/github-issues')>()),
  openIssueRepository: mocks.openIssueRepository,
}))

import { verifyIssueIntegration } from './issue-integration'

const credential = { type: 'github_issues' as const, appId: '1', privateKey: 'key', installationId: 1 }

describe('verifyIssueIntegration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.openIssueRepository.mockResolvedValue({ fullName: 'my-org/renamed' })
  })

  it('GitHub で確かめ、GitHub が返した正式な名前を保存用に返す', async () => {
    expect(await verifyIssueIntegration(credential, ' my-org/tasks ')).toEqual({ ok: true, repository: 'my-org/renamed' })
    expect(mocks.openIssueRepository).toHaveBeenCalledExactlyOnceWith(credential, 'my-org/tasks')
  })

  it.each([
    ['認証情報がない', null, 'my-org/tasks', '認証情報'],
    // スキャン用の App の認証情報は、Issue 用の接続に使わない
    ['スキャン用の認証情報', { ...credential, type: 'github' as const, method: 'private_key' as const }, 'my-org/tasks', '認証情報'],
    ['リポジトリがない', credential, undefined, 'owner/repo'],
    ['リポジトリの形が違う', credential, 'my-org/tasks/../x', 'owner/repo'],
  ])('%sときは、GitHub に問い合わせずに断る', async (_, value, repository, message) => {
    expect(await verifyIssueIntegration(value, repository)).toEqual({ ok: false, error: expect.stringContaining(message) })
    expect(mocks.openIssueRepository).not.toHaveBeenCalled()
  })

  it('リポジトリが条件を満たさなければ、理由の付いたエラーをそのまま投げる', async () => {
    const error = new GitHubIssuesError('非公開ではない', 'INVALID_CONNECTION')
    mocks.openIssueRepository.mockRejectedValue(error)
    await expect(verifyIssueIntegration(credential, 'my-org/tasks')).rejects.toBe(error)
  })
})
