import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { getDeploymentInfo } from './deployment-info'

const ENV_KEYS = ['GIT_COMMIT_SHA', 'GIT_BRANCH', 'BUILD_TIME', 'GIT_REPOSITORY'] as const

const original: Record<string, string | undefined> = {}

beforeEach(() => {
  for (const key of ENV_KEYS) {
    original[key] = process.env[key]
    delete process.env[key]
  }
})

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (original[key] === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = original[key]
    }
  }
})

describe('getDeploymentInfo', () => {
  it('ビルド時の値からコミット情報と GitHub リンクを組み立てる', () => {
    process.env['GIT_COMMIT_SHA'] = 'f2eb3ea1234567890abcdef1234567890abcdef1'
    process.env['GIT_BRANCH'] = 'claude/auto-sync-credential-management-cif4l4'
    process.env['BUILD_TIME'] = '2026-08-16T13:34:16Z'
    process.env['GIT_REPOSITORY'] = 'sota1235/seiton'

    expect(getDeploymentInfo()).toEqual({
      commitSha: 'f2eb3ea1234567890abcdef1234567890abcdef1',
      shortCommitSha: 'f2eb3ea',
      branch: 'claude/auto-sync-credential-management-cif4l4',
      builtAt: '2026-08-16T13:34:16Z',
      commitUrl:
        'https://github.com/sota1235/seiton/commit/f2eb3ea1234567890abcdef1234567890abcdef1',
      isBuilt: true,
    })
  })

  it('環境変数が無い（ローカル開発）場合は isBuilt: false になる', () => {
    const info = getDeploymentInfo()

    expect(info.isBuilt).toBe(false)
    expect(info.commitSha).toBeNull()
    expect(info.shortCommitSha).toBeNull()
    expect(info.branch).toBeNull()
    expect(info.commitUrl).toBeNull()
  })

  it('空文字・空白のみの値は未設定として扱う', () => {
    process.env['GIT_COMMIT_SHA'] = '   '
    process.env['GIT_BRANCH'] = ''

    const info = getDeploymentInfo()

    expect(info.isBuilt).toBe(false)
    expect(info.branch).toBeNull()
  })

  it('リポジトリが owner/repo 形式でない場合はリンクを組み立てない', () => {
    process.env['GIT_COMMIT_SHA'] = 'abc1234'
    process.env['GIT_REPOSITORY'] = 'not a repo/../etc'

    const info = getDeploymentInfo()

    expect(info.commitSha).toBe('abc1234')
    expect(info.commitUrl).toBeNull()
  })

  it('リポジトリ未設定でもコミット情報自体は表示できる', () => {
    process.env['GIT_COMMIT_SHA'] = 'abcdef1234567'

    const info = getDeploymentInfo()

    expect(info.shortCommitSha).toBe('abcdef1')
    expect(info.commitUrl).toBeNull()
    expect(info.isBuilt).toBe(true)
  })
})
