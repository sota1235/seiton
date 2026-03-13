import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const stsSend = vi.fn()
  const iamSend = vi.fn()
  const smSend = vi.fn()
  return { stsSend, iamSend, smSend }
})

vi.mock('@aws-sdk/client-sts', () => {
  function STSClient() {
    // @ts-expect-error mock constructor
    this.send = mocks.stsSend
  }
  return { STSClient, AssumeRoleCommand: vi.fn() }
})

vi.mock('@aws-sdk/client-iam', () => {
  function IAMClient() {
    // @ts-expect-error mock constructor
    this.send = mocks.iamSend
  }
  return {
    IAMClient,
    ListUsersCommand: vi.fn(),
    ListAccessKeysCommand: vi.fn(),
    GetAccessKeyLastUsedCommand: vi.fn(),
  }
})

vi.mock('@aws-sdk/client-secrets-manager', () => {
  function SecretsManagerClient() {
    // @ts-expect-error mock constructor
    this.send = mocks.smSend
  }
  return {
    SecretsManagerClient,
    ListSecretsCommand: vi.fn(),
  }
})

import { createAwsClients, fetchIamAccessKeys, fetchSecretsManagerSecrets, logAwsScannerError } from './aws-fetch'
import { IAMClient } from '@aws-sdk/client-iam'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'

describe('createAwsClients', () => {
  beforeEach(() => vi.clearAllMocks())

  it('AssumeRole 成功時に IAMClient と SecretsManagerClient を返す', async () => {
    mocks.stsSend.mockResolvedValueOnce({
      Credentials: {
        AccessKeyId: 'AKID',
        SecretAccessKey: 'SECRET',
        SessionToken: 'TOKEN',
      },
    })

    const clients = await createAwsClients('arn:aws:iam::123456789012:role/TestRole', 'ap-northeast-1')

    expect(clients.iam).toBeInstanceOf(IAMClient)
    expect(clients.secretsManager).toBeInstanceOf(SecretsManagerClient)
  })

  it('クレデンシャルが欠損している場合エラーをスローする', async () => {
    mocks.stsSend.mockResolvedValueOnce({
      Credentials: {
        AccessKeyId: 'AKID',
        SecretAccessKey: undefined,
        SessionToken: 'TOKEN',
      },
    })

    await expect(createAwsClients('arn:aws:iam::123456789012:role/TestRole', 'ap-northeast-1'))
      .rejects.toThrow('credentials are missing')
  })

  it('AssumeRole 失敗時にエラーをスローする', async () => {
    mocks.stsSend.mockRejectedValueOnce(new Error('Access denied'))

    await expect(createAwsClients('arn:aws:iam::123456789012:role/TestRole', 'ap-northeast-1'))
      .rejects.toThrow('Access denied')
  })
})

describe('fetchIamAccessKeys', () => {
  beforeEach(() => vi.clearAllMocks())

  it('単一ユーザー・単一キーを正しく返す', async () => {
    const iam = new IAMClient({})

    mocks.iamSend
      .mockResolvedValueOnce({
        Users: [{ UserName: 'user1' }],
        IsTruncated: false,
      })
      .mockResolvedValueOnce({
        AccessKeyMetadata: [{
          AccessKeyId: 'AKIA1234567890ABCDEF',
          Status: 'Active',
          CreateDate: new Date('2024-01-01'),
        }],
        IsTruncated: false,
      })
      .mockResolvedValueOnce({
        AccessKeyLastUsed: {
          LastUsedDate: new Date('2024-06-01'),
          ServiceName: 's3',
          Region: 'us-east-1',
        },
      })

    const result = await fetchIamAccessKeys(iam)

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      userName: 'user1',
      accessKeyId: 'AKIA1234567890ABCDEF',
      status: 'Active',
      lastUsedService: 's3',
      lastUsedRegion: 'us-east-1',
    })
  })

  it('複数ユーザー・複数キーを正しく返す', async () => {
    const iam = new IAMClient({})

    mocks.iamSend
      .mockResolvedValueOnce({
        Users: [{ UserName: 'user1' }, { UserName: 'user2' }],
        IsTruncated: false,
      })
      // user1 のキー
      .mockResolvedValueOnce({
        AccessKeyMetadata: [
          { AccessKeyId: 'AKIA0001', Status: 'Active', CreateDate: new Date('2024-01-01') },
          { AccessKeyId: 'AKIA0002', Status: 'Inactive', CreateDate: new Date('2024-02-01') },
        ],
        IsTruncated: false,
      })
      .mockResolvedValueOnce({ AccessKeyLastUsed: {} })
      .mockResolvedValueOnce({ AccessKeyLastUsed: {} })
      // user2 のキー
      .mockResolvedValueOnce({
        AccessKeyMetadata: [
          { AccessKeyId: 'AKIA0003', Status: 'Active', CreateDate: new Date('2024-03-01') },
        ],
        IsTruncated: false,
      })
      .mockResolvedValueOnce({ AccessKeyLastUsed: {} })

    const result = await fetchIamAccessKeys(iam)

    expect(result).toHaveLength(3)
    expect(result.map((r) => r.accessKeyId)).toEqual(['AKIA0001', 'AKIA0002', 'AKIA0003'])
  })

  it('ListUsers のページネーションを処理する', async () => {
    const iam = new IAMClient({})

    mocks.iamSend
      .mockResolvedValueOnce({
        Users: [{ UserName: 'user1' }],
        IsTruncated: true,
        Marker: 'next-page',
      })
      .mockResolvedValueOnce({
        Users: [{ UserName: 'user2' }],
        IsTruncated: false,
      })
      // user1 keys
      .mockResolvedValueOnce({ AccessKeyMetadata: [], IsTruncated: false })
      // user2 keys
      .mockResolvedValueOnce({ AccessKeyMetadata: [], IsTruncated: false })

    const result = await fetchIamAccessKeys(iam)

    expect(result).toHaveLength(0)
    // ListUsers 2回 + ListAccessKeys 2回 = 4回
    expect(mocks.iamSend).toHaveBeenCalledTimes(4)
  })

  it('GetAccessKeyLastUsed の情報を含む', async () => {
    const iam = new IAMClient({})

    mocks.iamSend
      .mockResolvedValueOnce({
        Users: [{ UserName: 'user1' }],
        IsTruncated: false,
      })
      .mockResolvedValueOnce({
        AccessKeyMetadata: [{
          AccessKeyId: 'AKIA1234',
          Status: 'Active',
          CreateDate: new Date('2024-01-01'),
        }],
        IsTruncated: false,
      })
      .mockResolvedValueOnce({
        AccessKeyLastUsed: {
          LastUsedDate: new Date('2024-12-01'),
          ServiceName: 'iam',
          Region: 'ap-northeast-1',
        },
      })

    const result = await fetchIamAccessKeys(iam)

    expect(result[0]?.lastUsedDate).toEqual(new Date('2024-12-01'))
    expect(result[0]?.lastUsedService).toBe('iam')
    expect(result[0]?.lastUsedRegion).toBe('ap-northeast-1')
  })

  it('ユーザー単位のエラーでも他のユーザーのキーは取得できる', async () => {
    const iam = new IAMClient({})

    mocks.iamSend
      .mockResolvedValueOnce({
        Users: [{ UserName: 'user1' }, { UserName: 'user2' }],
        IsTruncated: false,
      })
      // user1: ListAccessKeys 失敗
      .mockRejectedValueOnce(new Error('user1 access denied'))
      // user2: 正常
      .mockResolvedValueOnce({
        AccessKeyMetadata: [{
          AccessKeyId: 'AKIA9999',
          Status: 'Active',
          CreateDate: new Date('2024-01-01'),
        }],
        IsTruncated: false,
      })
      .mockResolvedValueOnce({ AccessKeyLastUsed: {} })

    const result = await fetchIamAccessKeys(iam)

    expect(result).toHaveLength(1)
    expect(result[0]?.userName).toBe('user2')
  })

  it('ListUsers エラー時は空配列を返す', async () => {
    const iam = new IAMClient({})

    mocks.iamSend.mockRejectedValueOnce(new Error('ListUsers failed'))

    const result = await fetchIamAccessKeys(iam)

    expect(result).toEqual([])
  })
})

describe('fetchSecretsManagerSecrets', () => {
  beforeEach(() => vi.clearAllMocks())

  it('シークレットを正しく変換して返す', async () => {
    const sm = new SecretsManagerClient({})

    mocks.smSend.mockResolvedValueOnce({
      SecretList: [{
        Name: 'my-secret',
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:my-secret-abc123',
        CreatedDate: new Date('2024-01-01'),
        LastChangedDate: new Date('2024-06-01'),
        LastAccessedDate: new Date('2024-12-01'),
        Tags: [],
        Description: 'Test secret',
      }],
      NextToken: undefined,
    })

    const result = await fetchSecretsManagerSecrets(sm)

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      name: 'my-secret',
      arn: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:my-secret-abc123',
      createdDate: new Date('2024-01-01'),
    })
  })

  it('タグ情報を正しく変換する', async () => {
    const sm = new SecretsManagerClient({})

    mocks.smSend.mockResolvedValueOnce({
      SecretList: [{
        Name: 'tagged-secret',
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:tagged-secret-abc123',
        Tags: [
          { Key: 'env', Value: 'production' },
          { Key: 'team', Value: 'platform' },
        ],
      }],
      NextToken: undefined,
    })

    const result = await fetchSecretsManagerSecrets(sm)

    expect(result[0]?.tags).toEqual({ env: 'production', team: 'platform' })
  })

  it('ページネーションを処理する', async () => {
    const sm = new SecretsManagerClient({})

    mocks.smSend
      .mockResolvedValueOnce({
        SecretList: [{
          Name: 'secret-1',
          ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:secret-1-abc',
        }],
        NextToken: 'page2',
      })
      .mockResolvedValueOnce({
        SecretList: [{
          Name: 'secret-2',
          ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:secret-2-def',
        }],
        NextToken: undefined,
      })

    const result = await fetchSecretsManagerSecrets(sm)

    expect(result).toHaveLength(2)
    expect(mocks.smSend).toHaveBeenCalledTimes(2)
  })

  it('エラー時は空配列を返す', async () => {
    const sm = new SecretsManagerClient({})

    mocks.smSend.mockRejectedValueOnce(new Error('ListSecrets failed'))

    const result = await fetchSecretsManagerSecrets(sm)

    expect(result).toEqual([])
  })
})

describe('logAwsScannerError', () => {
  beforeEach(() => vi.clearAllMocks())

  it('AccessDeniedException は warn レベルで出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Access denied'), {
      name: 'AccessDeniedException',
      $metadata: { httpStatusCode: 403 },
    })

    logAwsScannerError('test context', err)

    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Permission error')
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('HTTP 403 は warn レベルで出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Forbidden'), {
      name: 'SomeOtherError',
      $metadata: { httpStatusCode: 403 },
    })

    logAwsScannerError('test context', err)

    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('HTTP 500 は error レベルで出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Internal server error'), {
      name: 'InternalServerError',
      $metadata: { httpStatusCode: 500 },
    })

    logAwsScannerError('test context', err)

    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy.mock.calls[0]?.[0]).toContain('HTTP 500')
    expect(warnSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('非 HTTP エラーは error レベルで出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    logAwsScannerError('test context', new Error('network error'))

    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy.mock.calls[0]?.[0]).toContain('Unexpected error')
    expect(warnSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })
})
