import { createScanLogCollector } from './scan-log-collector'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'

const mocks = vi.hoisted(() => {
  const applyOwnerLabels = vi.fn()
  // AWS SDK モック
  const accountClientMock = vi.fn()
  const paginateListRegionsMock = vi.fn()
  const paginateListSecretsMock = vi.fn()
  const paginateListUsersMock = vi.fn()
  const paginateListAccessKeysMock = vi.fn()
  const iamSendMock = vi.fn()
  // ExternalId の確認で呼ばれる AssumeRole。既定は「条件があるため拒否」
  const assumeRoleMock = vi.fn()
  const fromTemporaryCredentialsMock = vi.fn((_: { params: Record<string, unknown> }) => assumeRoleMock)

  // DB transaction 内部のモック（identityLocations 用）
  const txFindFirstMock = vi.fn()
  const txReturningMock = vi.fn().mockResolvedValue([])
  const txWhereMock = vi.fn((_: unknown) => ({ returning: txReturningMock }))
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
    applyOwnerLabels,
    accountClientMock,
    paginateListRegionsMock,
    paginateListSecretsMock,
    paginateListUsersMock,
    paginateListAccessKeysMock,
    iamSendMock,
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

vi.mock('@aws-sdk/client-account', () => ({
  AccountClient: function AccountClient(config: { region: string }) {
    mocks.accountClientMock(config.region)
  },
  paginateListRegions: mocks.paginateListRegionsMock,
}))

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
  SecretsManagerClient: function SecretsManagerClient(this: Record<string, unknown>, config: { region: string }) {
    this.region = config.region
  },
  paginateListSecrets: mocks.paginateListSecretsMock,
}))

vi.mock('@aws-sdk/credential-providers', () => ({
  fromTemporaryCredentials: mocks.fromTemporaryCredentialsMock,
}))

// 実 DB で確かめる（location-owners.integration.test.ts）
vi.mock('./location-owners', () => ({
  applyOwnerLabels: mocks.applyOwnerLabels,
  loadOwnerDirectory: vi.fn(),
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
    identityLocations: { identifier: 'identifier' },
    identityCredentials: {},
    resolveServiceKeyType: mocks.resolveServiceKeyTypeMock,
    autoActivateForIntegration: mocks.autoActivateForIntegrationMock,
    resolveLocationType: mocks.resolveLocationTypeMock,
  }
})

import { parseAWSIntegrationConfig, scanAWSIntegration } from './aws'

function asyncPages<T>(pages: T[]): AsyncIterable<T> {
  return (async function* () {
    for (const page of pages) {
      yield page
    }
  })()
}

describe('parseAWSIntegrationConfig', () => {
  it('roleArn と regions を取り出し、AssumeRole と IAM には指定によらず標準のリージョンを使う', () => {
    expect(
      parseAWSIntegrationConfig({
        roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
        regions: ['ap-northeast-1', 'us-east-1'],
      }),
    ).toEqual({
      roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
      regions: ['ap-northeast-1', 'us-east-1'],
      primaryRegion: 'us-east-1',
    })
  })

  it.each([
    ['arn:aws:iam::123456789012:role/x', 'us-east-1'],
    ['arn:aws-cn:iam::123456789012:role/x', 'cn-northwest-1'],
    ['arn:aws-us-gov:iam::123456789012:role/x', 'us-gov-west-1'],
  ])('すべてのリージョンの指定では、%s の AssumeRole を %s で行う', (roleArn, primaryRegion) => {
    expect(parseAWSIntegrationConfig({ roleArn, regions: 'all' })).toEqual({ roleArn, regions: 'all', primaryRegion })
  })

  it('複数リージョンに対応する前の config（region）も読み、前後の空白を落とす', () => {
    expect(
      parseAWSIntegrationConfig({
        roleArn: ' arn:aws:iam::123456789012:role/seiton-scanner ',
        region: ' us-east-1 ',
      }),
    ).toEqual({
      roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
      regions: ['us-east-1'],
      primaryRegion: 'us-east-1',
    })
  })

  it.each([
    ['roleArn がない', { regions: ['ap-northeast-1'] }],
    ['region がない', { roleArn: 'arn:aws:iam::123456789012:role/x' }],
    ['空文字', { roleArn: '', regions: [''] }],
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
      regions: ['ap-northeast-1'],
    },
    displayName: 'Test AWS',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveServiceKeyTypeMock.mockResolvedValue({ serviceId: 'svc-aws', keyTypeId: 'kt-iam-access-key' })
    mocks.resolveLocationTypeMock.mockResolvedValue({ serviceId: 'lsvc-aws', typeId: 'ltype-aws-sm' })
    mocks.assumeRoleMock.mockRejectedValue(accessDenied())
  })

  function accessDenied(): Error {
    return Object.assign(new Error('User is not authorized to perform: sts:AssumeRole'), { name: 'AccessDenied' })
  }

  /** AssumeRole に渡した引数。1 件目が ExternalId の確認、2 件目がスキャン本体 */
  function assumeRoleParams() {
    const params = mocks.fromTemporaryCredentialsMock.mock.calls.map(([options]) => options.params)
    expect(params).toHaveLength(2)
    return { check: params[0]!, scan: params[1]! }
  }

  /** ロールを使った取得も、DB への書き込みも行っていないこと */
  function expectRoleUnused() {
    // スキャン本体の AssumeRole を用意していない（確認の 1 回だけ）
    expect(mocks.fromTemporaryCredentialsMock).toHaveBeenCalledTimes(1)
    expect(mocks.paginateListRegionsMock).not.toHaveBeenCalled()
    expect(mocks.paginateListSecretsMock).not.toHaveBeenCalled()
    expect(mocks.paginateListUsersMock).not.toHaveBeenCalled()
    expect(mocks.autoActivateForIntegrationMock).not.toHaveBeenCalled()
    expect(mocks.transactionMock).not.toHaveBeenCalled()
  }

  it('組織 ID を ExternalId として渡し、config の値は使わない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      ...mockIntegration,
      config: { ...mockIntegration.config, externalId: 'org-2', ExternalId: 'org-2' },
    })
    setupDiscovery({})

    await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(assumeRoleParams().scan['ExternalId']).toBe('org-1')
  })

  it('信頼ポリシーに ExternalId の条件があれば警告しない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({})
    const collector = createScanLogCollector()

    await scanAWSIntegration('integration-1', 'org-1', collector)

    expect(collector.hasWarnings()).toBe(false)
    // 確認では組織の正しい値を渡さない（渡すと条件の有無を区別できない）。
    // 値の形だけを見る条件を「条件がある」と見誤らないよう、組織 ID と同じ作り方（cuid2）の値にする
    const { scan, check } = assumeRoleParams()
    expect(check['ExternalId']).toMatch(/^[a-z0-9]{24}$/)
    expect(check['ExternalId']).not.toBe('org-1')
    // ExternalId 以外の条件で拒否された場合と混同しないよう、残りの引数は揃える
    expect({ ...check, ExternalId: null }).toEqual({ ...scan, ExternalId: null })
  })

  it('別の ExternalId でも引き受けられるロールは、ロールを使わずにスキャンを中止する', async () => {
    // すべてのリージョンを選んだ接続は、リージョンの一覧もロールで取得する。それより先に止めること
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      ...mockIntegration,
      config: { ...mockIntegration.config, regions: 'all' },
    })
    mocks.assumeRoleMock.mockResolvedValue({ accessKeyId: 'x', secretAccessKey: 'x' })
    setupDiscovery({ secrets: [{ name: 'secret-a' }] })
    const collector = createScanLogCollector()

    // ほかの組織のロールの ARN を登録しても、その中身が台帳に入らないこと
    await expect(scanAWSIntegration('integration-1', 'org-1', collector)).rejects.toThrow(
      /ExternalId の条件がないため、スキャンを中止しました/,
    )

    expectRoleUnused()
    expect(collector.drain()).toEqual([])
  })

  it('拒否以外の理由で確認に失敗した場合も、条件があるとはみなさず中止する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.assumeRoleMock.mockRejectedValue(new Error('socket hang up'))
    setupDiscovery({ secrets: [{ name: 'secret-a' }] })

    // 画面に出るエラーだけで切り分けられるよう、確認できなかった理由まで含めること
    await expect(scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      /確認できなかったため、スキャンを中止しました.*socket hang up/,
    )

    expectRoleUnused()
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
    users?: Array<{ userName: string; accessKeyIds: string[]; status?: string | null }>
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
              Status: user.status === undefined ? 'Active' : (user.status ?? undefined),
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
        name: 'Secrets Manager: ap-northeast-1 / prod/db-password',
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

  describe('複数リージョン', () => {
    const multiRegion = {
      ...mockIntegration,
      config: { roleArn: mockIntegration.config.roleArn, regions: ['ap-northeast-1', 'us-east-1'] },
    }

    /** リージョンごとの ListSecrets の結果。null は取得の失敗 */
    function setupRegions(secretsByRegion: Record<string, string[] | null>, integration: unknown = multiRegion) {
      mocks.integrationsFindFirstMock.mockResolvedValueOnce(integration)
      setupDiscovery({ users: [{ userName: 'alice', accessKeyIds: ['AKIAALICE111111111'] }] })
      mocks.paginateListSecretsMock.mockImplementation(({ client }: { client: { region: string } }) => {
        const names = secretsByRegion[client.region]
        return names ? asyncPages([{ SecretList: names.map((Name) => ({ Name })) }]) : failingPage()
      })
      mocks.txFindFirstMock.mockResolvedValue(undefined)
      mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)
    }

    /** アーカイブの対象を絞る条件に、取得できなかったリージョンの除外が含まれるか */
    function archiveConditions(): string {
      const dialect = new PgDialect()
      return mocks.txWhereMock.mock.calls
        .map(([condition]) => dialect.sqlToQuery(condition as SQL).params.join(' '))
        .join(' ')
    }

    it('すべてのリージョンのシークレットを取り込み、IAM は 1 回だけ取得する', async () => {
      setupRegions({ 'ap-northeast-1': ['db-password'], 'us-east-1': ['db-password'] })

      const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

      expect(result).toMatchObject({ found: 3, created: 2, credentialsCreated: 1 })
      expect(mocks.txValuesMock.mock.calls.map(([values]) => values.identifier).filter(Boolean)).toEqual([
        'aws_secrets_manager:ap-northeast-1:db-password',
        'aws_secrets_manager:us-east-1:db-password',
      ])
      expect(mocks.paginateListUsersMock).toHaveBeenCalledTimes(1)
      expect(archiveConditions()).not.toContain(':%')
    })

    it('一部のリージョンだけ失敗したら、残りを反映して警告し、失敗したリージョンはアーカイブしない', async () => {
      setupRegions({ 'ap-northeast-1': ['db-password'], 'us-east-1': null })
      const collector = createScanLogCollector()

      const result = await scanAWSIntegration('integration-1', 'org-1', collector)

      expect(result).toMatchObject({ found: 2, created: 1, credentialsCreated: 1 })
      expect(collector.drain()).toContainEqual(
        expect.objectContaining({ level: 'warn', message: expect.stringMatching(/us-east-1.*AccessDenied/) }),
      )
      expect(archiveConditions()).toContain('aws_secrets_manager:us-east-1:%')
      expect(archiveConditions()).not.toContain('aws_secrets_manager:ap-northeast-1:%')
    })

    describe('すべてのリージョン', () => {
      const allRegions = { ...multiRegion, config: { ...multiRegion.config, regions: 'all' } }

      function setupEnabledRegions(...names: string[]) {
        mocks.paginateListRegionsMock.mockReturnValue(asyncPages([{ Regions: names.map((RegionName) => ({ RegionName })) }]))
      }

      it('アカウントで有効なリージョンを調べてスキャンする', async () => {
        setupRegions({ 'ap-northeast-1': ['a'], 'eu-west-1': ['b'] }, allRegions)
        setupEnabledRegions('ap-northeast-1', 'eu-west-1')

        const result = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

        expect(result).toMatchObject({ found: 3, created: 2 })
        expect(mocks.accountClientMock).toHaveBeenCalledWith('us-east-1')
      })

      it.each([
        ['SCP による拒否', 'with an explicit deny in a service control policy', 'info'],
        ['ほかの権限不足', 'because no identity-based policy allows it', 'warn'],
      ])('%s のリージョンは 決まったレベルで記録し、アーカイブしない', async (_label, message, level) => {
        setupRegions({ 'ap-northeast-1': ['a'] }, allRegions)
        setupEnabledRegions('ap-northeast-1', 'eu-west-1')
        mocks.paginateListSecretsMock.mockImplementation(({ client }: { client: { region: string } }) => {
          if (client.region === 'ap-northeast-1') return asyncPages([{ SecretList: [{ Name: 'a' }] }])
          throw Object.assign(new Error(message), { name: 'AccessDeniedException' })
        })
        const collector = createScanLogCollector()

        await scanAWSIntegration('integration-1', 'org-1', collector)

        expect(collector.drain()).toContainEqual(
          expect.objectContaining({ level, message: expect.stringContaining('リージョン eu-west-1') }),
        )
        expect(archiveConditions()).toContain('aws_secrets_manager:eu-west-1:%')
      })

      it.each([
        ['account:ListRegions がない', 'is not authorized to perform: account:ListRegions', true],
        ['ロールを引き受けられない', 'is not authorized to perform: sts:AssumeRole', false],
      ])('%s ためリージョンの一覧を取得できなければ、DB を変更せずエラーにする', async (_label, message, advised) => {
        mocks.integrationsFindFirstMock.mockResolvedValueOnce(allRegions)
        mocks.paginateListRegionsMock.mockImplementation(() => {
          throw Object.assign(new Error(message), { name: 'AccessDenied' })
        })

        const error = await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector()).catch((e: Error) => e)

        expect((error as Error).message).toContain(message)
        // 権限の追加を案内するのは、それで直るときだけ
        expect((error as Error).message.includes('IAM ポリシーで account:ListRegions を許可')).toBe(advised)
        expect(mocks.transactionMock).not.toHaveBeenCalled()
      })

      it('IAM の失敗で中止するときは、その理由を先に示し、SCP で禁止しているリージョンは含めない', async () => {
        mocks.integrationsFindFirstMock.mockResolvedValueOnce(allRegions)
        setupEnabledRegions('ap-northeast-1', 'eu-west-1')
        mocks.paginateListUsersMock.mockReturnValue(failingPage())
        mocks.paginateListSecretsMock.mockImplementation(({ client }: { client: { region: string } }) => {
          if (client.region === 'ap-northeast-1') return asyncPages([{ SecretList: [] }])
          throw Object.assign(new Error('explicit deny in a service control policy'), { name: 'AccessDeniedException' })
        })

        await expect(scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow(
          /existing data\. IAM \(ListUsers\): AccessDenied$/,
        )
      })
    })

    it('すべてのリージョンで失敗したらエラーにし、DB を変更しない', async () => {
      setupRegions({ 'ap-northeast-1': null, 'us-east-1': null })

      await expect(scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow(
        /ap-northeast-1.*AccessDenied.*us-east-1.*AccessDenied/,
      )
      expect(mocks.transactionMock).not.toHaveBeenCalled()
    })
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

  it.each([
    ['Active', 'active'],
    ['Inactive', 'inactive'],
  ])('Access Key の状態 %s を issuer_status に %s として保存する', async (status, expected) => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({ users: [{ userName: 'ci-user', accessKeyIds: ['AKIAEXAMPLE1234567'], status }] })
    mocks.txCredentialFindFirstMock.mockResolvedValue({ id: 'cred-existing' })

    await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(mocks.txSetMock).toHaveBeenCalledWith(
      expect.objectContaining({ issuerStatus: expected, issuerMissingSince: null }),
    )
  })

  it('新しく見つけた Access Key の状態も保存する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({ users: [{ userName: 'ci-user', accessKeyIds: ['AKIAEXAMPLE1234567'], status: 'Inactive' }] })
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(mocks.txSetMock).toHaveBeenCalledWith(expect.objectContaining({ issuerStatus: 'inactive' }))
  })

  it('状態が返らなかった Access Key は、保存済みの状態を上書きしない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupDiscovery({ users: [{ userName: 'ci-user', accessKeyIds: ['AKIAEXAMPLE1234567'], status: null }] })
    mocks.txCredentialFindFirstMock.mockResolvedValue({ id: 'cred-existing' })

    await scanAWSIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(mocks.txSetMock).toHaveBeenCalledWith(expect.objectContaining({ issuerMissingSince: null }))
    expect(mocks.txSetMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ issuerStatus: expect.anything() }),
    )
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
    expect([...mocks.applyOwnerLabels.mock.lastCall![2].labelsByIdentifier.values()]).toEqual([
      expect.arrayContaining([{ key: 'created_by', value: 'creator@example.com' }]),
    ])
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
