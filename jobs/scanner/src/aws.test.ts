import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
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

  // DB transaction 内部のモック（nhiLinks 用）
  const txNhiLinksFindFirstMock = vi.fn()

  // DB top-level モック
  const integrationsFindFirstMock = vi.fn()
  const transactionMock = vi.fn()

  // aws-fetch モック
  const createAwsClientsMock = vi.fn()
  const fetchIamAccessKeysMock = vi.fn()
  const fetchSecretsManagerSecretsMock = vi.fn()

  return {
    txFindFirstMock,
    txReturningMock,
    txWhereMock,
    txSetMock,
    txValuesMock,
    txInsertMock,
    txUpdateMock,
    txCredentialFindFirstMock,
    txNhiLinksFindFirstMock,
    integrationsFindFirstMock,
    transactionMock,
    createAwsClientsMock,
    fetchIamAccessKeysMock,
    fetchSecretsManagerSecretsMock,
  }
})

// DB モック
vi.mock('@seiton/db', () => {
  const mockTx = {
    query: {
      identityLocations: { findFirst: mocks.txFindFirstMock },
      identityCredentials: { findFirst: mocks.txCredentialFindFirstMock },
      nhiLinks: { findFirst: mocks.txNhiLinksFindFirstMock },
    },
    insert: mocks.txInsertMock,
    update: mocks.txUpdateMock,
  }
  mocks.transactionMock.mockImplementation(
    async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx),
  )

  return {
    db: {
      query: { integrations: { findFirst: mocks.integrationsFindFirstMock } },
      transaction: mocks.transactionMock,
    },
    integrations: {},
    identityLocations: {},
    identityCredentials: {},
    nhiLinks: {},
  }
})

// aws-fetch モック
vi.mock('./aws-fetch', () => ({
  createAwsClients: mocks.createAwsClientsMock,
  fetchIamAccessKeys: mocks.fetchIamAccessKeysMock,
  fetchSecretsManagerSecrets: mocks.fetchSecretsManagerSecretsMock,
  logAwsScannerError: vi.fn(),
}))

import { scanAwsIntegration, parseAwsConfig, extractAccountId } from './aws'

describe('parseAwsConfig', () => {
  it('有効な config をパースする', () => {
    const result = parseAwsConfig({ roleArn: 'arn:aws:iam::123456789012:role/Test', region: 'ap-northeast-1' })
    expect(result).toEqual({ roleArn: 'arn:aws:iam::123456789012:role/Test', region: 'ap-northeast-1' })
  })

  it('config が null の場合エラーをスローする', () => {
    expect(() => parseAwsConfig(null)).toThrow('missing or invalid')
  })

  it('roleArn が欠損している場合エラーをスローする', () => {
    expect(() => parseAwsConfig({ region: 'us-east-1' })).toThrow('missing roleArn')
  })

  it('region が欠損している場合エラーをスローする', () => {
    expect(() => parseAwsConfig({ roleArn: 'arn:aws:iam::123456789012:role/Test' })).toThrow('missing region')
  })
})

describe('extractAccountId', () => {
  it('標準的な ARN からアカウント ID を抽出する', () => {
    expect(extractAccountId('arn:aws:iam::123456789012:role/ScannerRole')).toBe('123456789012')
  })

  it('aws-cn パーティションに対応する', () => {
    expect(extractAccountId('arn:aws-cn:iam::987654321098:role/ScannerRole')).toBe('987654321098')
  })

  it('aws-us-gov パーティションに対応する', () => {
    expect(extractAccountId('arn:aws-us-gov:iam::111222333444:role/ScannerRole')).toBe('111222333444')
  })

  it('不正な ARN はエラーをスローする', () => {
    expect(() => extractAccountId('invalid-arn')).toThrow('Cannot extract account ID')
  })
})

describe('scanAwsIntegration', () => {
  const mockIntegration = {
    id: 'int-aws-1',
    organizationId: 'org-1',
    type: 'aws' as const,
    config: { roleArn: 'arn:aws:iam::123456789012:role/ScannerRole', region: 'ap-northeast-1' },
    displayName: 'Test AWS',
  }

  const mockIamClient = { __type: 'iam' }
  const mockSmClient = { __type: 'sm' }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createAwsClientsMock.mockResolvedValue({ iam: mockIamClient, secretsManager: mockSmClient })
    mocks.fetchIamAccessKeysMock.mockResolvedValue([])
    mocks.fetchSecretsManagerSecretsMock.mockResolvedValue([])
  })

  it('インテグレーションが存在しない場合エラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(undefined)

    await expect(scanAwsIntegration('unknown', 'org-1')).rejects.toThrow('not found')
  })

  it('AWS 以外のインテグレーションタイプはエラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      ...mockIntegration,
      type: 'github',
    })

    await expect(scanAwsIntegration('int-aws-1', 'org-1')).rejects.toThrow('not an AWS integration')
  })

  it('config に roleArn がない場合エラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      ...mockIntegration,
      config: { region: 'us-east-1' },
    })

    await expect(scanAwsIntegration('int-aws-1', 'org-1')).rejects.toThrow('missing roleArn')
  })

  it('config に region がない場合エラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      ...mockIntegration,
      config: { roleArn: 'arn:aws:iam::123456789012:role/ScannerRole' },
    })

    await expect(scanAwsIntegration('int-aws-1', 'org-1')).rejects.toThrow('missing region')
  })

  it('Secrets Manager シークレットを新規 INSERT する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.fetchSecretsManagerSecretsMock.mockResolvedValueOnce([{
      name: 'my-secret',
      arn: 'arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:my-secret-abc',
      createdDate: new Date('2024-01-01'),
      lastChangedDate: undefined,
      lastAccessedDate: undefined,
      tags: {},
      rawMetadata: { name: 'my-secret' },
    }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined) // Location not found

    const result = await scanAwsIntegration('int-aws-1', 'org-1')

    expect(result.found).toBe(1)
    expect(result.created).toBe(1)
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(1)
    expect(mocks.txValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        locationType: 'aws_secrets_manager',
        identifier: 'aws_secrets_manager:arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:my-secret-abc',
        path: 'my-secret',
      }),
    )
  })

  it('既存シークレットの lastSeenAt と rawMetadata を更新する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.fetchSecretsManagerSecretsMock.mockResolvedValueOnce([{
      name: 'existing-secret',
      arn: 'arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:existing-abc',
      createdDate: new Date('2024-01-01'),
      lastChangedDate: undefined,
      lastAccessedDate: undefined,
      tags: {},
      rawMetadata: { name: 'existing-secret' },
    }])
    mocks.txFindFirstMock.mockResolvedValueOnce({ id: 'loc-existing' })

    const result = await scanAwsIntegration('int-aws-1', 'org-1')

    expect(result.found).toBe(1)
    expect(result.updated).toBe(1)
    expect(result.created).toBe(0)
    const setCall = mocks.txSetMock.mock.calls[0]?.[0]
    expect(setCall).toMatchObject({ deletedAt: null })
  })

  it('IAM アクセスキー: Location + Credential + Link を作成する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.fetchIamAccessKeysMock.mockResolvedValueOnce([{
      userName: 'deploy-user',
      accessKeyId: 'AKIA1234567890ABCDEF',
      status: 'Active',
      createDate: new Date('2024-01-01'),
      lastUsedDate: undefined,
      lastUsedService: undefined,
      lastUsedRegion: undefined,
      rawMetadata: {},
    }])

    // Location not found
    mocks.txFindFirstMock.mockResolvedValue(undefined)
    // Credential not found
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)
    // Link not found
    mocks.txNhiLinksFindFirstMock.mockResolvedValue(undefined)

    const result = await scanAwsIntegration('int-aws-1', 'org-1')

    expect(result.found).toBe(1)
    expect(result.credentialsCreated).toBe(1)
    // Location + Credential + Link = 3 inserts
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(3)
  })

  it('同一ユーザーの複数アクセスキー: Location は1つ、Credential は2つ作成する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.fetchIamAccessKeysMock.mockResolvedValueOnce([
      {
        userName: 'deploy-user',
        accessKeyId: 'AKIA0001AAAA',
        status: 'Active',
        createDate: new Date('2024-01-01'),
        lastUsedDate: undefined,
        lastUsedService: undefined,
        lastUsedRegion: undefined,
        rawMetadata: {},
      },
      {
        userName: 'deploy-user',
        accessKeyId: 'AKIA0002BBBB',
        status: 'Inactive',
        createDate: new Date('2024-02-01'),
        lastUsedDate: undefined,
        lastUsedService: undefined,
        lastUsedRegion: undefined,
        rawMetadata: {},
      },
    ])

    // 1つ目のキー: Location not found → 新規作成
    mocks.txFindFirstMock.mockResolvedValue(undefined)
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)
    mocks.txNhiLinksFindFirstMock.mockResolvedValue(undefined)

    const result = await scanAwsIntegration('int-aws-1', 'org-1')

    expect(result.found).toBe(2)
    expect(result.credentialsCreated).toBe(2)
    // Location 1 + Credential 2 + Link 2 = 5 inserts
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(5)
  })

  it('2回目のスキャンでは既存の Credential/Link は重複作成されない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.fetchIamAccessKeysMock.mockResolvedValueOnce([{
      userName: 'deploy-user',
      accessKeyId: 'AKIA1234567890ABCDEF',
      status: 'Active',
      createDate: new Date('2024-01-01'),
      lastUsedDate: undefined,
      lastUsedService: undefined,
      lastUsedRegion: undefined,
      rawMetadata: {},
    }])

    // Location 既存
    mocks.txFindFirstMock.mockResolvedValue({ id: 'loc-existing' })
    // Credential 既存
    mocks.txCredentialFindFirstMock.mockResolvedValue({ id: 'cred-existing' })
    // Link 既存
    mocks.txNhiLinksFindFirstMock.mockResolvedValue({ id: 'link-existing' })

    const result = await scanAwsIntegration('int-aws-1', 'org-1')

    expect(result.credentialsCreated).toBe(0)
    // Location update のみ、credential/link の insert なし
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
  })

  it('検出されなくなった Location を soft-delete する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.fetchSecretsManagerSecretsMock.mockResolvedValueOnce([{
      name: 'current-secret',
      arn: 'arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:current-abc',
      createdDate: new Date('2024-01-01'),
      lastChangedDate: undefined,
      lastAccessedDate: undefined,
      tags: {},
      rawMetadata: {},
    }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined) // 新規
    mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-old' }])

    const result = await scanAwsIntegration('int-aws-1', 'org-1')

    expect(result.deleted).toBe(1)
    const softDeleteSetCall = mocks.txSetMock.mock.calls.at(-1)?.[0]
    expect(softDeleteSetCall).toMatchObject({ deletedAt: expect.any(Date) })
  })

  it('0件検出時は全既存 Location を soft-delete する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-1' }, { id: 'loc-2' }])

    const result = await scanAwsIntegration('int-aws-1', 'org-1')

    expect(result).toMatchObject({ found: 0, created: 0, updated: 0, deleted: 2, credentialsCreated: 0 })
  })

  it('identifierHint はアクセスキー ID の末尾4文字を使用する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.fetchIamAccessKeysMock.mockResolvedValueOnce([{
      userName: 'test-user',
      accessKeyId: 'AKIA1234567890WXYZ',
      status: 'Active',
      createDate: new Date('2024-01-01'),
      lastUsedDate: undefined,
      lastUsedService: undefined,
      lastUsedRegion: undefined,
      rawMetadata: {},
    }])

    mocks.txFindFirstMock.mockResolvedValue(undefined)
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)
    mocks.txNhiLinksFindFirstMock.mockResolvedValue(undefined)

    await scanAwsIntegration('int-aws-1', 'org-1')

    // Credential insert の呼び出しを確認（2回目の insert = Credential）
    const credentialInsertCall = mocks.txValuesMock.mock.calls[1]?.[0]
    expect(credentialInsertCall).toMatchObject({
      keyType: 'iam_access_key',
      identifierHint: 'WXYZ',
      sensitivityLevel: 'high',
      serviceName: 'AWS IAM (test-user)',
    })
  })
})
