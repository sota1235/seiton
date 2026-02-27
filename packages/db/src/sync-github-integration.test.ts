import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const findFirstMock = vi.fn()
  const updateSetMock = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) })
  const updateMock = vi.fn().mockReturnValue({ set: updateSetMock })
  const insertValuesMock = vi.fn().mockResolvedValue(undefined)
  const insertMock = vi.fn().mockReturnValue({ values: insertValuesMock })

  return {
    findFirstMock,
    updateSetMock,
    updateMock,
    insertMock,
    insertValuesMock,
  }
})

vi.mock('@seiton/shared', () => ({
  getGitHubConfig: vi.fn(),
}))

vi.mock('./index', () => ({
  db: {
    query: {
      integrations: { findFirst: mocks.findFirstMock },
    },
    update: mocks.updateMock,
    insert: mocks.insertMock,
  },
}))

vi.mock('./schema/index', () => ({
  integrations: {},
}))

import { syncGitHubIntegration } from './sync-github-integration'
import { getGitHubConfig } from '@seiton/shared'

const mockedGetGitHubConfig = vi.mocked(getGitHubConfig)

describe('syncGitHubIntegration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('環境変数が設定されていない場合、既存の active な integration を disconnected にする', async () => {
    mockedGetGitHubConfig.mockReturnValue(null)
    mocks.findFirstMock.mockResolvedValueOnce({
      id: 'github-123',
      status: 'active',
      type: 'github',
    })

    await syncGitHubIntegration('org-1')

    expect(mocks.updateMock).toHaveBeenCalledTimes(1)
    expect(mocks.updateSetMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'disconnected' }),
    )
  })

  it('環境変数が未設定で既存レコードも無い場合は何もしない', async () => {
    mockedGetGitHubConfig.mockReturnValue(null)
    mocks.findFirstMock.mockResolvedValueOnce(undefined)

    await syncGitHubIntegration('org-1')

    expect(mocks.updateMock).not.toHaveBeenCalled()
    expect(mocks.insertMock).not.toHaveBeenCalled()
  })

  it('環境変数が未設定で既存レコードが既に disconnected の場合は更新しない', async () => {
    mockedGetGitHubConfig.mockReturnValue(null)
    mocks.findFirstMock.mockResolvedValueOnce({
      id: 'github-123',
      status: 'disconnected',
      type: 'github',
    })

    await syncGitHubIntegration('org-1')

    expect(mocks.updateMock).not.toHaveBeenCalled()
  })

  it('環境変数が設定されていて既存レコードがない場合は新規作成する', async () => {
    mockedGetGitHubConfig.mockReturnValue({
      method: 'private_key',
      appId: '12345',
      privateKey: 'test-key',
      installationId: 67890,
    })
    mocks.findFirstMock.mockResolvedValueOnce(undefined)

    await syncGitHubIntegration('org-1')

    expect(mocks.insertMock).toHaveBeenCalledTimes(1)
    expect(mocks.insertValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'github-67890',
        organizationId: 'org-1',
        type: 'github',
        status: 'active',
        config: { installationId: 67890 },
      }),
    )
  })

  it('環境変数が設定されていて既存レコードがある場合は config を更新する', async () => {
    mockedGetGitHubConfig.mockReturnValue({
      method: 'private_key',
      appId: '12345',
      privateKey: 'test-key',
      installationId: 67890,
    })
    mocks.findFirstMock.mockResolvedValueOnce({
      id: 'github-67890',
      status: 'active',
      type: 'github',
    })

    await syncGitHubIntegration('org-1')

    expect(mocks.updateMock).toHaveBeenCalledTimes(1)
    expect(mocks.updateSetMock).toHaveBeenCalledWith(
      expect.objectContaining({
        config: { installationId: 67890 },
        status: 'active',
      }),
    )
  })
})
