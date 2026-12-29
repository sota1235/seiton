import { describe, it, expect, vi, beforeEach } from 'vitest'

// vi.hoisted でモック変数をホイスト前に定義（_mocks / _mockTx プロパティ不要）
const mocks = vi.hoisted(() => {
  const txWhereMock = vi.fn().mockResolvedValue(undefined)
  const txSetMock = vi.fn((_: unknown) => ({ where: txWhereMock }))
  const txUpdateMock = vi.fn(() => ({ set: txSetMock }))

  const insertValuesMock = vi.fn().mockResolvedValue(undefined)
  const integrationsFindFirstMock = vi.fn()
  const transactionMock = vi.fn()
  const insertScanLogEntriesMock = vi.fn().mockResolvedValue(undefined)
  const recoverStaleRunningScanLogsMock = vi.fn().mockResolvedValue(0)
  const cleanupOldScanLogsMock = vi.fn().mockResolvedValue(0)

  const dbUpdateWhereMock = vi.fn().mockResolvedValue(undefined)
  const dbUpdateSetMock = vi.fn((_: unknown) => ({ where: dbUpdateWhereMock }))
  const dbUpdateMock = vi.fn(() => ({ set: dbUpdateSetMock }))

  return {
    txWhereMock,
    txSetMock,
    txUpdateMock,
    insertValuesMock,
    integrationsFindFirstMock,
    transactionMock,
    insertScanLogEntriesMock,
    recoverStaleRunningScanLogsMock,
    cleanupOldScanLogsMock,
    dbUpdateWhereMock,
    dbUpdateSetMock,
    dbUpdateMock,
  }
})

vi.mock('@seiton/db', () => {
  const mockTx = {
    update: mocks.txUpdateMock,
  }
  mocks.transactionMock.mockImplementation(
    async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx),
  )

  return {
    LOCATION_TYPE_KEYS: {
      GITHUB_REPO_SECRET: 'github_repo_secret',
      GITHUB_ORG_SECRET: 'github_org_secret',
      GITHUB_ENV_SECRET: 'github_env_secret',
      GITHUB_REPO: 'github_repo',
      GCP_SECRET_MANAGER: 'gcp_secret_manager',
      AWS_SECRETS_MANAGER: 'aws_secrets_manager',
    },
    db: {
      query: {
        integrations: { findFirst: mocks.integrationsFindFirstMock },
      },
      insert: vi.fn(() => ({ values: mocks.insertValuesMock })),
      update: mocks.dbUpdateMock,
      transaction: mocks.transactionMock,
    },
    integrations: {},
    scanLogs: {},
    insertScanLogEntries: mocks.insertScanLogEntriesMock,
    recoverStaleRunningScanLogs: mocks.recoverStaleRunningScanLogsMock,
    cleanupOldScanLogs: mocks.cleanupOldScanLogsMock,
  }
})

vi.mock('./github', () => ({
  scanGitHubIntegration: vi.fn(),
}))

vi.mock('./gcp', () => ({
  scanGCPIntegration: vi.fn(),
}))

vi.mock('./cloudflare', () => ({
  scanCloudflareIntegration: vi.fn(),
}))

vi.mock('./aws', () => ({
  scanAWSIntegration: vi.fn(),
}))

vi.mock('./anthropic', () => ({
  scanAnthropicIntegration: vi.fn(),
}))

vi.mock('./openai', () => ({
  scanOpenAIIntegration: vi.fn(),
}))

vi.mock('./devin', () => ({
  scanDevinIntegration: vi.fn(),
}))

import { scanGitHubIntegration } from './github'
import { scanGCPIntegration } from './gcp'
import { scanCloudflareIntegration } from './cloudflare'
import { scanAWSIntegration } from './aws'
import { scanAnthropicIntegration } from './anthropic'
import { scanOpenAIIntegration } from './openai'
import { scanDevinIntegration } from './devin'
import { runScan } from './index'

describe('runScan', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('スキャン開始時に scan_logs へ running ステータスで INSERT する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 0,
      created: 0,
      updated: 0,
      deleted: 0,
      deployKeysCreated: 0,
    })

    await runScan('int-1', 'org-1')

    expect(mocks.insertValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'running', integrationId: 'int-1' }),
    )
  })

  it('scanLogId 指定時は INSERT せず既存の scan_logs 行を running に更新する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 0,
      created: 0,
      updated: 0,
      deleted: 0,
      deployKeysCreated: 0,
    })

    await runScan('int-1', 'org-1', { scanLogId: 'log-queued' })

    expect(mocks.insertValuesMock).not.toHaveBeenCalled()
    expect(mocks.dbUpdateSetMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'running', errorMessage: null, finishedAt: null }),
    )
  })

  it('GitHub インテグレーションの場合 scanGitHubIntegration を呼び出す', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 3,
      created: 1,
      updated: 2,
      deleted: 0,
      deployKeysCreated: 0,
    })

    await runScan('int-1', 'org-1')

    expect(scanGitHubIntegration).toHaveBeenCalledWith('int-1', 'org-1', expect.anything())
  })

  it('スキャン成功後に scan_logs を success ステータスで更新する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 5,
      created: 2,
      updated: 3,
      deleted: 0,
      deployKeysCreated: 0,
    })

    await runScan('int-1', 'org-1')

    const setCall = mocks.txSetMock.mock.calls[0]?.[0]
    expect(setCall).toMatchObject({
      status: 'success',
      locationsFound: 5,
      locationsNew: 2,
      locationsUpdated: 3,
      locationsDeleted: 0,
    })
  })

  it('インテグレーションが存在しない場合 scan_logs を failed で更新してエラーを再スローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(undefined)

    await expect(runScan('unknown', 'org-1')).rejects.toThrow('not found')

    const setCall = mocks.txSetMock.mock.calls[0]?.[0]
    expect(setCall).toMatchObject({
      status: 'failed',
      errorMessage: expect.stringContaining('not found'),
    })
  })

  it('Google Cloud インテグレーションの場合 scanGCPIntegration を呼び出す', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'gcp',
      organizationId: 'org-1',
    })
    vi.mocked(scanGCPIntegration).mockResolvedValueOnce({
      found: 2,
      created: 1,
      updated: 1,
      deleted: 0,
      credentialsCreated: 0,
    })

    await runScan('int-1', 'org-1')

    expect(scanGCPIntegration).toHaveBeenCalledWith('int-1', 'org-1', expect.anything())
  })

  it('Cloudflare インテグレーションの場合 scanCloudflareIntegration を呼び出す', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'cloudflare',
      organizationId: 'org-1',
    })
    vi.mocked(scanCloudflareIntegration).mockResolvedValueOnce({
      found: 2,
      created: 1,
      updated: 1,
      deleted: 0,
      credentialsCreated: 0,
      credentialsUpdated: 0,
    })

    await runScan('int-1', 'org-1')

    expect(scanCloudflareIntegration).toHaveBeenCalledWith('int-1', 'org-1', expect.anything())
  })

  it('Anthropic インテグレーションの場合 scanAnthropicIntegration を呼び出す', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'anthropic',
      organizationId: 'org-1',
    })
    vi.mocked(scanAnthropicIntegration).mockResolvedValueOnce({
      found: 3,
      created: 0,
      updated: 0,
      deleted: 0,
      credentialsCreated: 3,
    })

    await runScan('int-1', 'org-1')

    expect(scanAnthropicIntegration).toHaveBeenCalledWith('int-1', 'org-1', expect.anything())
  })

  it('OpenAI インテグレーションの場合 scanOpenAIIntegration を呼び出す', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'openai',
      organizationId: 'org-1',
    })
    vi.mocked(scanOpenAIIntegration).mockResolvedValueOnce({
      found: 3,
      created: 0,
      updated: 0,
      deleted: 0,
      credentialsCreated: 3,
    })

    await runScan('int-1', 'org-1')

    expect(scanOpenAIIntegration).toHaveBeenCalledWith('int-1', 'org-1', expect.anything())
  })

  it('Devin インテグレーションの場合 scanDevinIntegration を呼び出す', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({ id: 'int-1', type: 'devin', organizationId: 'org-1' })
    vi.mocked(scanDevinIntegration).mockResolvedValueOnce({
      found: 1, created: 1, updated: 0, deleted: 0, credentialsCreated: 0, credentialsUpdated: 0,
    })

    await runScan('int-1', 'org-1')

    expect(scanDevinIntegration).toHaveBeenCalledWith('int-1', 'org-1', expect.anything())
  })

  it('AWS インテグレーションの場合 scanAWSIntegration を呼び出す', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'aws',
      organizationId: 'org-1',
    })
    vi.mocked(scanAWSIntegration).mockResolvedValueOnce({
      found: 2,
      created: 1,
      updated: 1,
      deleted: 0,
      credentialsCreated: 0,
      credentialsUpdated: 0,
    })

    await runScan('int-1', 'org-1')

    expect(scanAWSIntegration).toHaveBeenCalledWith('int-1', 'org-1', expect.anything())
  })

  it('未対応のインテグレーションタイプはエラーを再スローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'azure',
      organizationId: 'org-1',
    })

    await expect(runScan('int-1', 'org-1')).rejects.toThrow('Unsupported integration type')

    expect(mocks.txSetMock.mock.calls[0]?.[0]).toMatchObject({ status: 'failed' })
  })

  it('スキャン失敗時に integrations.errorCount をインクリメントする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(undefined)

    await expect(runScan('unknown', 'org-1')).rejects.toThrow()

    // scan_logs.failed 更新（1回目）と integrations.errorCount 更新（2回目）の2回呼ばれる
    expect(mocks.txUpdateMock).toHaveBeenCalledTimes(2)
    // 2回目の set 呼び出しで errorCount と lastError がセットされていることを確認
    const errorCountSetCall = mocks.txSetMock.mock.calls[1]?.[0]
    expect(errorCountSetCall).toMatchObject({
      errorCount: expect.anything(), // sql`errorCount + 1` の Drizzle SQL 式
      lastError: expect.stringContaining('not found'),
    })
  })

  it('trigger と triggeredBy を scan_logs に記録する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 0, created: 0, updated: 0, deleted: 0, deployKeysCreated: 0,
    })

    await runScan('int-1', 'org-1', { trigger: 'manual', triggeredBy: 'user-1' })

    expect(mocks.insertValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'manual', triggeredBy: 'user-1' }),
    )
  })

  it('options 未指定の場合 trigger は scheduled として記録する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 0, created: 0, updated: 0, deleted: 0, deployKeysCreated: 0,
    })

    await runScan('int-1', 'org-1')

    expect(mocks.insertValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'scheduled', triggeredBy: null }),
    )
  })

  it('開始前に放置された running を interrupted に回収する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 0, created: 0, updated: 0, deleted: 0, deployKeysCreated: 0,
    })

    await runScan('int-1', 'org-1')

    expect(mocks.recoverStaleRunningScanLogsMock).toHaveBeenCalledWith({
      organizationId: 'org-1',
      integrationId: 'int-1',
    })
  })

  it('スキャナが返した内訳（summary）を scan_logs に記録する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    const summary = [
      { resource: 'github_secrets', found: 3, created: 1, updated: 2, deleted: 0 },
      { resource: 'github_deploy_keys', found: 2, credentialsCreated: 1 },
    ]
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 3, created: 1, updated: 2, deleted: 0, deployKeysCreated: 1, summary,
    })

    await runScan('int-1', 'org-1')

    expect(mocks.txSetMock.mock.calls[0]?.[0]).toMatchObject({ status: 'success', summary })
  })

  it('スキャン中に警告が記録された場合 status を partial にする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockImplementationOnce(async (_id, _org, collector) => {
      collector?.warn('プロジェクト x の取得に失敗しました')
      return { found: 1, created: 0, updated: 1, deleted: 0, deployKeysCreated: 0 }
    })

    await runScan('int-1', 'org-1')

    expect(mocks.txSetMock.mock.calls[0]?.[0]).toMatchObject({ status: 'partial' })
  })

  it('完走時に collector の entries を scan_log_entries へ一括 INSERT する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockImplementationOnce(async (_id, _org, collector) => {
      collector?.info('スキャンを開始しました')
      collector?.warn('一部の取得に失敗しました')
      return { found: 0, created: 0, updated: 0, deleted: 0, deployKeysCreated: 0 }
    })

    await runScan('int-1', 'org-1')

    expect(mocks.insertScanLogEntriesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        entries: [
          expect.objectContaining({ sequence: 1, level: 'info', message: 'スキャンを開始しました' }),
          expect.objectContaining({ sequence: 2, level: 'warn', message: '一部の取得に失敗しました' }),
        ],
      }),
    )
  })

  it('スキャン失敗時にもエラーの entry を記録する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(undefined)

    await expect(runScan('unknown', 'org-1')).rejects.toThrow('not found')

    expect(mocks.insertScanLogEntriesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        entries: [
          expect.objectContaining({ level: 'error', message: expect.stringContaining('not found') }),
        ],
      }),
    )
  })

  it('スキャン成功後に保持期間を超えた履歴を掃除する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 0, created: 0, updated: 0, deleted: 0, deployKeysCreated: 0,
    })

    await runScan('int-1', 'org-1')

    expect(mocks.cleanupOldScanLogsMock).toHaveBeenCalledWith({
      organizationId: 'org-1',
      integrationId: 'int-1',
    })
  })

  it('entries の記録に失敗してもスキャン自体は成功する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 0, created: 0, updated: 0, deleted: 0, deployKeysCreated: 0,
    })
    mocks.insertScanLogEntriesMock.mockRejectedValueOnce(new Error('insert failed'))

    await expect(runScan('int-1', 'org-1')).resolves.toBeUndefined()

    // スキャン結果（success）の記録は行われている
    expect(mocks.txSetMock.mock.calls[0]?.[0]).toMatchObject({ status: 'success' })
  })

  it('2000 文字を超えるエラーメッセージは切り詰めて記録する', async () => {
    const longType = 'x'.repeat(3000)
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: longType,
      organizationId: 'org-1',
    })

    await expect(runScan('int-1', 'org-1')).rejects.toThrow('Unsupported integration type')

    const setCall = mocks.txSetMock.mock.calls[0]?.[0] as { errorMessage: string }
    expect(setCall.errorMessage).toHaveLength(2000)
    const lastErrorCall = mocks.txSetMock.mock.calls[1]?.[0] as { lastError: string }
    expect(lastErrorCall.lastError).toHaveLength(2000)
  })

  it('スキャナが応答しないまま中断された場合、完了を待たずに failed を記録して中断の理由で reject する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    // 外部 API が応答せず、決着しないスキャナ
    vi.mocked(scanGitHubIntegration).mockReturnValueOnce(new Promise(() => {}))
    const controller = new AbortController()

    const running = runScan('int-1', 'org-1', { scanLogId: 'log-1', signal: controller.signal })
    // スキャナの起動まで進んでから中断する
    await vi.waitFor(() => expect(scanGitHubIntegration).toHaveBeenCalled())
    controller.abort(new Error('制限時間（25 分）を超えたため打ち切りました'))

    await expect(running).rejects.toThrow('制限時間（25 分）を超えたため打ち切りました')
    // running のまま残さず、失敗として記録する
    expect(mocks.txSetMock.mock.calls[0]?.[0]).toMatchObject({
      status: 'failed',
      errorMessage: '制限時間（25 分）を超えたため打ち切りました',
    })
    expect(mocks.txSetMock.mock.calls[1]?.[0]).toMatchObject({
      lastError: '制限時間（25 分）を超えたため打ち切りました',
    })
  })

  it('開始時点で既に中断されている場合はスキャナを起動しない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    const controller = new AbortController()
    controller.abort(new Error('aborted before start'))

    await expect(runScan('int-1', 'org-1', { signal: controller.signal })).rejects.toThrow(
      'aborted before start',
    )
    expect(scanGitHubIntegration).not.toHaveBeenCalled()
    expect(mocks.txSetMock.mock.calls[0]?.[0]).toMatchObject({ status: 'failed' })
  })

  it('履歴の掃除に失敗してもスキャン自体は成功する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      id: 'int-1',
      type: 'github',
      organizationId: 'org-1',
    })
    vi.mocked(scanGitHubIntegration).mockResolvedValueOnce({
      found: 0, created: 0, updated: 0, deleted: 0, deployKeysCreated: 0,
    })
    mocks.cleanupOldScanLogsMock.mockRejectedValueOnce(new Error('cleanup failed'))

    await expect(runScan('int-1', 'org-1')).resolves.toBeUndefined()
  })
})
