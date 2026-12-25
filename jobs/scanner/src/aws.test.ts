import { createScanLogCollector } from './scan-log-collector'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  // AWS SDK モック
  const paginateListSecretsMock = vi.fn()
  const paginateListUsersMock = vi.fn()
  const paginateListAccessKeysMock = vi.fn()
  const iamSendMock = vi.fn()
  // STS の代役。ロールの信頼ポリシーが受け入れる外部 ID を trustPolicy で差し替える
  // （acceptedExternalId: null = 外部 ID を検証しないロール）
  const trustPolicy: { acceptedExternalId: string | null } = { acceptedExternalId: 'seiton-org-1' }
  const assumeRoleMock = vi.fn(async (params: { ExternalId?: string }) => {
    if (trustPolicy.acceptedExternalId === null || params.ExternalId === trustPolicy.acceptedExternalId) {
      return { accessKeyId: 'ASIAEXAMPLE', secretAccessKey: 'secret', sessionToken: 'token' }
    }
    // STS は信頼ポリシーの条件を満たさない AssumeRole を AccessDenied で拒否する
    throw Object.assign(
      new Error('User: arn:aws:sts::111111111111:assumed-role/seiton-scanner-runtime/seiton-scanner-runtime is not authorized to perform: sts:AssumeRole on resource: arn:aws:iam::123456789012:role/seiton-scanner'),
      { name: 'AccessDenied' },
    )
  })
  // fromTemporaryCredentials は「呼び出すと AssumeRole する関数」を返す
  const fromTemporaryCredentialsMock = vi.fn(
    (options: { params: { ExternalId?: string } }) => () => assumeRoleMock(options.params),
  )

  // DB transaction 内部のモック（identityLocations 用）
  const txFindFirstMock = vi.fn()
  const txReturningMock = vi.fn().mockResolvedValue([])
  const txWhereMock = vi.fn(() => ({ returning: txReturningMock }))
  const txSetMock = vi.fn((_: unknown) => ({ where: txWhereMock }))
  const txValuesMock = vi.fn().mockResolvedValue(undefined)
  const txInsertMock = vi.fn(() => ({ values: txValuesMock }))
  const txUpdateMock = vi.fn(() => ({ set: txSetMock }))

  // DB transaction 内部のモック（identityCredentials 用）
  const txCredentialFindFirstMock = vi.fn()

  // DB top-level モック
  const integrationsFindFirstMock = vi.fn()
  const transactionMock = vi.fn()

  // credential-config-service モック
  const resolveServiceKeyTypeMock = vi.fn()
  const autoActivateForIntegrationMock = vi.fn().mockResolvedValue(null)
  const resolveLocationTypeMock = vi.fn()

  return {
    paginateListSecretsMock,
    paginateListUsersMock,
    paginateListAccessKeysMock,
    iamSendMock,
    trustPolicy,
    assumeRoleMock,
    fromTemporaryCredentialsMock,
    txFindFirstMock,
    txReturningMock,
    txWhereMock,
    txSetMock,
    txValuesMock,
    txInsertMock,
    txUpdateMock,
    txCredentialFindFirstMock,
    integrationsFindFirstMock,
    transactionMock,
    resolveServiceKeyTypeMock,
    autoActivateForIntegrationMock,
    resolveLocationTypeMock,
  }
})

vi.mock('@aws-sdk/client-iam', () => ({
  IAMClient: function IAMClient(this: Record<string, unknown>) {
    this.send = mocks.iamSendMock
  },
  paginateListUsers: mocks.paginateListUsersMock,
  paginateListAccessKeys: mocks.paginateListAccessKeysMock,
  GetAccessKeyLastUsedCommand: function GetAccessKeyLastUsedCommand(this: Record<string, unknown>, input: unknown) {
    this.input = input
  },
}))

vi.mock('@aws-sdk/client-secrets-manager', () => ({
  SecretsManagerClient: function SecretsManagerClient(this: Record<string, unknown>) {},
  paginateListSecrets: mocks.paginateListSecretsMock,
}))

vi.mock('@aws-sdk/credential-providers', () => ({
  fromTemporaryCredentials: mocks.fromTemporaryCredentialsMock,
}))

// DB モック
vi.mock('@seiton/db', () => {
  const mockTx = {
    query: {
      identityLocations: { findFirst: mocks.txFindFirstMock },
      identityCredentials: { findFirst: mocks.txCredentialFindFirstMock },
    },
    insert: mocks.txInsertMock,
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
      query: { integrations: { findFirst: mocks.integrationsFindFirstMock } },
      insert: vi.fn(() => ({ values: vi.fn().mockResolvedValue(undefined) })),
      update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) })) })),
      transaction: mocks.transactionMock,
    },
    integrations: {},
    identityLocations: {},
    identityCredentials: {},
    resolveServiceKeyType: mocks.resolveServiceKeyTypeMock,
    autoActivateForIntegration: mocks.autoActivateForIntegrationMock,
    resolveLocationType: mocks.resolveLocationTypeMock,
  }
})

import {
  AWSExternalIdNotEnforcedError,
  assertRoleRejectsForeignExternalId,
  parseAWSIntegrationConfig,
  scanAWSIntegration,
} from './aws'

function asyncPages<T>(pages: T[]): AsyncIterable<T> {
  return (async function* () {
    for (const page of pages) {
      yield page
    }
  })()
}

describe('parseAWSIntegrationConfig', () => {
  it('roleArn と region を取り出す', () => {
    expect(
      parseAWSIntegrationConfig({
        roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
        region: 'ap-northeast-1',
      }),
    ).toEqual({
      roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
      region: 'ap-northeast-1',
    })
  })

  it('前後の空白を落とす', () => {
    expect(
      parseAWSIntegrationConfig({
        roleArn: ' arn:aws:iam::123456789012:role/seiton-scanner ',
        region: ' us-east-1 ',
      }),
    ).toEqual({
      roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
      region: 'us-east-1',
    })
  })

  it.each([
    ['roleArn がない', { region: 'ap-northeast-1' }],
    ['region がない', { roleArn: 'arn:aws:iam::123456789012:role/x' }],
    ['空文字', { roleArn: '', region: '' }],
    ['config が null', null],
  ])('%s 場合はエラーをスローする', (_label, config) => {
    expect(() => parseAWSIntegrationConfig(config)).toThrow('missing roleArn or region')
  })
})

describe('scanAWSIntegration', () => {
  const mockIntegration = {
    id: 'integration-1',
    organizationId: 'org-1',
    type: 'aws' as const,
    config: {
      roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
      region: 'ap-northeast-1',
    },
    displayName: 'Test AWS',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    // 既定は「この組織（org-1）の外部 ID を必須にした、正しく設定されたロール」
    mocks.trustPolicy.acceptedExternalId = 'seiton-org-1'
    mocks.resolveServiceKeyTypeMock.mockResolvedValue({ serviceId: 'svc-aws', keyTypeId: 'kt-iam-access-key' })
    mocks.resolveLocationTypeMock.mockResolvedValue({ serviceId: 'lsvc-aws', typeId: 'ltype-aws-sm' })
  })

  /** iteration 開始時に投げる AsyncIterable。AWS SDK の paginator の失敗を模す */
  function failingPage(): AsyncIterable<never> {
    return {
      [Symbol.asyncIterator]() {
        return { next: () => Promise.reject(new Error('AccessDenied')) }
      },
    } as AsyncIterable<never>
  }

  function setupDiscovery(params: {
    secrets?: Array<{ name: string; tags?: Array<{ Key: string; Value: string }> }>
    users?: Array<{ userName: string; accessKeyIds: string[] }>
    lastUsedAt?: Date
  }) {
    mocks.paginateListSecretsMock.mockReturnValue(
      asyncPages([
        {
          SecretList: (params.secrets ?? []).map((s) => ({
            Name: s.name,
            ARN: `arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:${s.name}-AbCdEf`,
            Tags: s.tags ?? [],
          })),
        },
      ]),
    )
    mocks.paginateListUsersMock.mockReturnValue(
      asyncPages([
        { Users: (params.users ?? []).map((u) => ({ UserName: u.userName })) },
      ]),
    )
    for (const user of params.users ?? []) {
      mocks.paginateListAccessKeysMock.mockReturnValueOnce(
        asyncPages([
          {
            AccessKeyMetadata: user.accessKeyIds.map((id) => ({
              AccessKeyId: id,
              UserName: user.userName,
              Status: 'Active',
            })),
          },
        ]),
      )
    }
    // GetAccessKeyLastUsed の応答（既定は「未使用」）
    mocks.iamSendMock.mockResolvedValue({ AccessKeyLastUsed: params.lastUsedAt ? { LastUsedDate: params.lastUsedAt } : {} })
  }

  it('インテグレーションが存在しない場合エラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(undefined)

    await expect(scanAWSIntegration('unknown-id', 'org-1', createScanLogCollector())).rejects.toThrow('not found')
  })

  it('AWS 以外のインテグレーションタイプはエラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      ...mockIntegration,
      type: 'gcp',
    })

    await expect(scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'not an AWS integration',
    )
  })

  it('config に roleArn / region がない場合エラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      ...mockIntegration,
      config: {},
    })

    await expect(scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'missing roleArn or region',
    )
  })

  it('新規シークレットを identity_location として INSERT する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({ secrets: [{ name: 'prod/db-password' }] })
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result).toMatchObject({ found: 1, created: 1, updated: 0, deleted: 0, credentialsCreated: 0, credentialsUpdated: 0 })
    // リソース種別ごとの内訳（scan_logs.summary）を返す
    expect(result.summary).toEqual([
      { resource: 'aws_secrets', found: 1, created: 1, updated: 0, deleted: 0 },
      { resource: 'aws_access_keys', found: 0, credentialsCreated: 0, credentialsUpdated: 0 },
    ])
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(1)
    expect(mocks.txValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: 'aws_secrets_manager:ap-northeast-1:prod/db-password',
        path: 'ap-northeast-1/prod/db-password',
        configUrl:
          'https://ap-northeast-1.console.aws.amazon.com/secretsmanager/secret?name=prod%2Fdb-password&region=ap-northeast-1',
      }),
    )
  })

  it('既存シークレットを UPDATE（lastSeenAt・rawMetadata 更新）する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({ secrets: [{ name: 'existing-secret' }] })
    mocks.txFindFirstMock.mockResolvedValueOnce({ id: 'loc-1' })

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result).toMatchObject({ found: 1, created: 0, updated: 1, deleted: 0, credentialsCreated: 0, credentialsUpdated: 0 })
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
    const setCall = mocks.txSetMock.mock.calls[0]?.[0]
    expect(setCall).toMatchObject({ archivedAt: null })
  })

  it('スキャンで検出されなくなったシークレットを soft-delete する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({ secrets: [{ name: 'current' }] })
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)
    mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-old' }])

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.deleted).toBe(1)
    const softDeleteSetCall = mocks.txSetMock.mock.calls.at(-1)?.[0]
    expect(softDeleteSetCall).toMatchObject({ archivedAt: expect.any(Date) })
  })

  it('シークレット一覧の取得に失敗した場合はエラーにし、DB を一切変更しない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.paginateListSecretsMock.mockReturnValue(failingPage())
    mocks.paginateListUsersMock.mockReturnValue(asyncPages([{ Users: [] }]))

    // 画面に出るエラーだけで切り分けられるよう、AWS が返した理由まで含めること
    await expect(scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      /ListSecrets.*AccessDenied/,
    )

    // 「0 件検出」と誤認して既存 Location を soft-delete しないこと
    expect(mocks.transactionMock).not.toHaveBeenCalled()
    expect(mocks.txUpdateMock).not.toHaveBeenCalled()
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
  })

  it('IAM ユーザー一覧の取得に失敗した場合もエラーにする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.paginateListSecretsMock.mockReturnValue(asyncPages([{ SecretList: [{ Name: 'secret-a' }] }]))
    mocks.paginateListUsersMock.mockReturnValue(failingPage())

    await expect(scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      /ListUsers.*AccessDenied/,
    )

    expect(mocks.transactionMock).not.toHaveBeenCalled()
  })

  it('一部ユーザーのアクセスキー取得だけ失敗した場合は、取得できた分を書き込んで継続する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.paginateListSecretsMock.mockReturnValue(asyncPages([{ SecretList: [] }]))
    mocks.paginateListUsersMock.mockReturnValue(
      asyncPages([{ Users: [{ UserName: 'alice' }, { UserName: 'bob' }] }]),
    )
    mocks.paginateListAccessKeysMock
      .mockReturnValueOnce(
        asyncPages([{ AccessKeyMetadata: [{ AccessKeyId: 'AKIAALICE111111111', UserName: 'alice' }] }]),
      )
      .mockReturnValueOnce(failingPage())
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    // 取得できた alice の分だけ登録され、スキャン自体は完了する
    expect(result.credentialsCreated).toBe(1)
  })

  it('シークレットが 0 件の場合、既存のすべての location を soft-delete する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({})
    mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-1' }, { id: 'loc-2' }])

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result).toMatchObject({ found: 0, created: 0, updated: 0, deleted: 2, credentialsCreated: 0, credentialsUpdated: 0 })
  })

  it('IAM Access Key 検出時に Credential のみ作成される（Location は作成しない）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({ users: [{ userName: 'ci-user', accessKeyIds: ['AKIAEXAMPLE1234567'] }] })
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(1)
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(1)
    const insertValues = mocks.txValuesMock.mock.calls[0]?.[0]
    expect(insertValues).toMatchObject({
      identifierHint: 'AKIAEXAMPLE1234567',
      // 名前は作成時に IAM ユーザー名から自動生成する
      name: 'ci-user',
      purpose: 'AWS IAM Access Key for ci-user',
      configUrl:
        'https://console.aws.amazon.com/iam/home#/users/details/ci-user?section=security_credentials',
    })
  })

  it('同じ Access Key の2回目のスキャンでは credential が重複作成されない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({ users: [{ userName: 'ci-user', accessKeyIds: ['AKIAEXAMPLE1234567'] }] })
    mocks.txCredentialFindFirstMock.mockResolvedValue({ id: 'cred-existing' })

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(0)
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
  })

  it('複数ユーザーの Access Key でそれぞれ Credential が作成される', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({
      users: [
        { userName: 'alice', accessKeyIds: ['AKIAALICE111111111'] },
        { userName: 'bob', accessKeyIds: ['AKIABOB11111111111', 'AKIABOB22222222222'] },
      ],
    })
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(3)
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(3)
  })

  it('新規 Credential に最終使用日時を保存する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    const lastUsed = new Date('2026-08-01T12:00:00Z')
    setupDiscovery({ users: [{ userName: 'ci-user', accessKeyIds: ['AKIAEXAMPLE1234567'] }], lastUsedAt: lastUsed })
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(mocks.txValuesMock).toHaveBeenCalledWith(expect.objectContaining({ lastUsedAt: lastUsed }))
  })

  it('既存 Credential の最終使用日時を更新する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    const lastUsed = new Date('2026-08-01T12:00:00Z')
    setupDiscovery({ users: [{ userName: 'ci-user', accessKeyIds: ['AKIAEXAMPLE1234567'] }], lastUsedAt: lastUsed })
    mocks.txCredentialFindFirstMock.mockResolvedValue({
      id: 'cred-existing',
      lastUsedAt: new Date('2026-07-01T00:00:00Z'),
    })

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    // 作成はされず、最終使用日時だけが前進する
    expect(result.credentialsCreated).toBe(0)
    expect(result.credentialsUpdated).toBe(1)
    expect(mocks.txSetMock).toHaveBeenCalledWith(expect.objectContaining({ lastUsedAt: lastUsed }))
    // スキャン履歴の内訳にも反映される
    expect(result.summary).toContainEqual(
      expect.objectContaining({ resource: 'aws_access_keys', credentialsUpdated: 1 }),
    )
  })

  it('最終使用日時に変化がなければ更新しない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    const lastUsed = new Date('2026-08-01T12:00:00Z')
    setupDiscovery({ users: [{ userName: 'ci-user', accessKeyIds: ['AKIAEXAMPLE1234567'] }], lastUsedAt: lastUsed })
    mocks.txCredentialFindFirstMock.mockResolvedValue({ id: 'cred-existing', lastUsedAt: lastUsed })

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsUpdated).toBe(0)
  })

  it('最終使用日時の取得に失敗した場合は警告を記録し、キー自体は登録する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({ users: [{ userName: 'ci-user', accessKeyIds: ['AKIAEXAMPLE1234567'] }] })
    // GetAccessKeyLastUsed だけ失敗させる（権限不足・スロットリング相当）
    mocks.iamSendMock.mockRejectedValue(new Error('AccessDenied'))
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    const collector = createScanLogCollector()
    const result = await scanAWSIntegration('integration-1', 'org-1', collector)

    // 検出は継続し、Credential は lastUsedAt: null で作成される
    expect(result.credentialsCreated).toBe(1)
    expect(mocks.txValuesMock).toHaveBeenCalledWith(expect.objectContaining({ lastUsedAt: null }))
    // 欠落が success として消えないよう、警告（= partial 判定）を残す
    expect(collector.hasWarnings()).toBe(true)
  })

  it('AWS サービスが解決できない場合は Access Key の Credential 作成をスキップする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({ users: [{ userName: 'ci-user', accessKeyIds: ['AKIAEXAMPLE1234567'] }] })
    mocks.resolveServiceKeyTypeMock.mockResolvedValue(null)

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(0)
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
  })

  it('タグから setterEmail を抽出する（created_by を優先）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({
      secrets: [
        {
          name: 'tagged-secret',
          tags: [
            { Key: 'created_by', Value: 'creator@example.com' },
            { Key: 'owner', Value: 'owner@example.com' },
          ],
        },
      ],
    })
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    const insertValues = mocks.txValuesMock.mock.calls[0]?.[0]
    expect(insertValues).toMatchObject({ setterEmail: 'creator@example.com' })
  })

  it('Location タイプが解決できない場合は location を書き込まないが soft-delete もしない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({ secrets: [{ name: 'secret-a' }] })
    mocks.resolveLocationTypeMock.mockResolvedValue(null)

    const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.created).toBe(0)
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
    // 検出済み identifier は seen に含まれるため、全件 soft-delete の分岐に落ちない
    // （notInArray 付きの soft-delete が 1 回呼ばれる。存在同期の update は別途走る）
    const softDeleteCalls = mocks.txSetMock.mock.calls.filter((call) => 'archivedAt' in (call[0] as object))
    expect(softDeleteCalls).toHaveLength(1)
  })
})

describe('外部 ID による他テナントのロール引き受け防止（confused deputy 対策）', () => {
  const config = {
    roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
    region: 'ap-northeast-1',
  }
  const mockIntegration = {
    id: 'integration-1',
    organizationId: 'org-1',
    type: 'aws' as const,
    config,
    displayName: 'Test AWS',
  }

  /** fromTemporaryCredentials に渡された AssumeRole のパラメータ（呼び出し順） */
  function assumeRoleParams(): Array<{ RoleArn: string; RoleSessionName: string; ExternalId?: string }> {
    return mocks.fromTemporaryCredentialsMock.mock.calls.map(([options]) => options.params as never)
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.trustPolicy.acceptedExternalId = 'seiton-org-1'
    mocks.resolveServiceKeyTypeMock.mockResolvedValue({ serviceId: 'svc-aws', keyTypeId: 'kt-iam-access-key' })
    mocks.resolveLocationTypeMock.mockResolvedValue({ serviceId: 'lsvc-aws', typeId: 'ltype-aws-sm' })
    mocks.paginateListSecretsMock.mockReturnValue(asyncPages([{ SecretList: [] }]))
    mocks.paginateListUsersMock.mockReturnValue(asyncPages([{ Users: [] }]))
  })

  describe('scanAWSIntegration', () => {
    it('スキャンに使う AssumeRole には、インテグレーションを所有する組織の外部 ID を付ける', async () => {
      mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)

      await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

      // 最後に作られるのが IAM / Secrets Manager クライアント用の認証情報
      expect(assumeRoleParams().at(-1)).toEqual({
        RoleArn: config.roleArn,
        RoleSessionName: 'seiton-scanner',
        ExternalId: 'seiton-org-1',
      })
    })

    it('外部 ID は DB の所有組織から導出する（別の組織の外部 ID は使われない）', async () => {
      mocks.integrationsFindFirstMock.mockResolvedValueOnce({ ...mockIntegration, organizationId: 'org-2' })
      mocks.trustPolicy.acceptedExternalId = 'seiton-org-2'

      await scanAWSIntegration('integration-1', 'org-2', createScanLogCollector())

      expect(assumeRoleParams().at(-1)?.ExternalId).toBe('seiton-org-2')
    })

    it('外部 ID を検証しないロールはスキャンせず、DB も変更しない', async () => {
      mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
      // 信頼ポリシーに sts:ExternalId の条件が無いロール（どの外部 ID でも引き受けられる）
      mocks.trustPolicy.acceptedExternalId = null

      await expect(
        scanAWSIntegration('integration-1', 'org-1', createScanLogCollector()),
      ).rejects.toBeInstanceOf(AWSExternalIdNotEnforcedError)

      // 保護されていないロールから一覧を取得しない・インベントリへ書き込まない
      expect(mocks.paginateListSecretsMock).not.toHaveBeenCalled()
      expect(mocks.paginateListUsersMock).not.toHaveBeenCalled()
      expect(mocks.transactionMock).not.toHaveBeenCalled()
    })

    it('他組織の外部 ID を必須にしているロール（他テナントのロール ARN を登録した場合）は読めない', async () => {
      mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
      // 被害者（org-victim）が正しく設定したロール。攻撃側（org-1）の外部 ID では引き受けられない
      mocks.trustPolicy.acceptedExternalId = 'seiton-org-victim'
      // 認証情報の解決（AssumeRole）は API 呼び出し時に行われる。拒否されたら一覧取得が失敗する
      const denied = (): AsyncIterable<never> => ({
        [Symbol.asyncIterator]() {
          return {
            next: async () => {
              await mocks.fromTemporaryCredentialsMock.mock.results.at(-1)?.value()
              throw new Error('unreachable: AssumeRole must be denied')
            },
          }
        },
      } as AsyncIterable<never>)
      mocks.paginateListSecretsMock.mockReturnValue(denied())
      mocks.paginateListUsersMock.mockReturnValue(denied())

      await expect(
        scanAWSIntegration('integration-1', 'org-1', createScanLogCollector()),
      ).rejects.toThrow(/not authorized to perform: sts:AssumeRole/)

      expect(mocks.assumeRoleMock).not.toHaveBeenCalledWith(
        expect.objectContaining({ ExternalId: 'seiton-org-victim' }),
      )
      expect(mocks.transactionMock).not.toHaveBeenCalled()
    })
  })

  describe('assertRoleRejectsForeignExternalId', () => {
    it('別の外部 ID を拒否するロールは検証を通る', async () => {
      await expect(assertRoleRejectsForeignExternalId(config)).resolves.toBeUndefined()
    })

    it('検証は、外部 ID だけを別組織のものに変えた AssumeRole で行う', async () => {
      await assertRoleRejectsForeignExternalId(config)

      const [probe] = assumeRoleParams()
      expect(probe).toMatchObject({ RoleArn: config.roleArn, RoleSessionName: 'seiton-scanner' })
      // 本物と同じ形式（seiton-<組織 ID>）で、どの組織のものでもない値
      expect(probe?.ExternalId).toMatch(/^seiton-[a-z0-9]{20,}$/)
      expect(probe?.ExternalId).not.toBe('seiton-org-1')
    })

    it('検証のたびに違う外部 ID を使う', async () => {
      // 固定値だと、その値だけを拒否する条件のロールでも検証を通ってしまう
      await assertRoleRejectsForeignExternalId(config)
      await assertRoleRejectsForeignExternalId(config)

      const [first, second] = assumeRoleParams()
      expect(first?.ExternalId).not.toBe(second?.ExternalId)
    })

    it('外部 ID の条件が無いロールは AWSExternalIdNotEnforcedError になる', async () => {
      mocks.trustPolicy.acceptedExternalId = null

      await expect(assertRoleRejectsForeignExternalId(config)).rejects.toThrow(
        'IAM ロールの信頼ポリシーが外部 ID を検証していないため、スキャンを中止しました',
      )
    })

    it('拒否以外の失敗（認証情報が無い等）では検証できていないため、エラーにして続行しない', async () => {
      mocks.assumeRoleMock.mockRejectedValueOnce(
        Object.assign(new Error('Could not load credentials from any providers'), {
          name: 'CredentialsProviderError',
        }),
      )

      // 利用者向けドキュメントのトラブルシューティングが参照する文言を残すこと
      await expect(assertRoleRejectsForeignExternalId(config)).rejects.toThrow(
        /Failed to verify that the IAM role requires the external ID.*Could not load credentials from any providers/,
      )
    })
  })
})
