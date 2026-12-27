import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  paginateListRegionsMock: vi.fn(),
  paginateListSecretsMock: vi.fn(),
  paginateListUsersMock: vi.fn(),
  paginateListAccessKeysMock: vi.fn(),
}))

vi.mock('./scanner-error', () => ({
  logScannerError: vi.fn(),
}))

vi.mock('@aws-sdk/client-account', () => ({
  paginateListRegions: mocks.paginateListRegionsMock,
}))

vi.mock('@aws-sdk/client-secrets-manager', () => ({
  paginateListSecrets: mocks.paginateListSecretsMock,
}))

vi.mock('@aws-sdk/client-iam', () => ({
  paginateListUsers: mocks.paginateListUsersMock,
  paginateListAccessKeys: mocks.paginateListAccessKeysMock,
  GetAccessKeyLastUsedCommand: function GetAccessKeyLastUsedCommand(this: Record<string, unknown>, input: unknown) {
    this.input = input
  },
}))

import {
  fetchEnabledRegions,
  fetchSecretsManagerSecrets,
  fetchIAMUsers,
  fetchIAMAccessKeys,
  toFetchErrorMessage,
} from './aws-fetch'
import type { AccountClient } from '@aws-sdk/client-account'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import type { IAMClient } from '@aws-sdk/client-iam'

function asyncPages<T>(pages: T[]): AsyncIterable<T> {
  return (async function* () {
    for (const page of pages) {
      yield page
    }
  })()
}

const dummySecretsClient = {} as SecretsManagerClient
const dummyIamClient = {} as IAMClient

/** GetAccessKeyLastUsed の応答を返す IAM クライアント */
function iamClientWithLastUsed(byKeyId: Record<string, Date | undefined>): IAMClient {
  return {
    send: vi.fn().mockImplementation((command: { input: { AccessKeyId: string } }) => {
      const lastUsedDate = byKeyId[command.input.AccessKeyId]
      return Promise.resolve({ AccessKeyLastUsed: lastUsedDate ? { LastUsedDate: lastUsedDate } : {} })
    }),
  } as unknown as IAMClient
}

describe('fetchEnabledRegions', () => {
  beforeEach(() => vi.clearAllMocks())

  it('有効なリージョンだけを、全ページから取得する', async () => {
    mocks.paginateListRegionsMock.mockReturnValue(
      asyncPages([{ Regions: [{ RegionName: 'us-east-1' }, {}] }, { Regions: [{ RegionName: 'ap-northeast-1' }] }]),
    )

    const result = await fetchEnabledRegions({} as AccountClient)

    expect(result).toEqual({ items: ['ap-northeast-1', 'us-east-1'], failed: false, errorMessage: null, permissionDenied: false })
    expect(mocks.paginateListRegionsMock.mock.calls[0]?.[1]).toMatchObject({
      RegionOptStatusContains: ['ENABLED', 'ENABLED_BY_DEFAULT'],
    })
  })
})

describe('fetchSecretsManagerSecrets', () => {
  beforeEach(() => vi.clearAllMocks())

  it('Secrets Manager のシークレットを DiscoveredAWSSecret 形式に変換して返す', async () => {
    mocks.paginateListSecretsMock.mockReturnValue(
      asyncPages([
        {
          SecretList: [
            {
              Name: 'prod/db-password',
              ARN: 'arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:prod/db-password-AbCdEf',
              Description: 'DB password',
              CreatedDate: new Date('2024-01-01T00:00:00Z'),
              LastChangedDate: new Date('2024-06-01T00:00:00Z'),
              RotationEnabled: true,
              Tags: [
                { Key: 'owner', Value: 'alice@example.com' },
                { Key: 'env', Value: 'production' },
              ],
            },
          ],
        },
      ]),
    )

    const result = await fetchSecretsManagerSecrets(dummySecretsClient, 'ap-northeast-1')

    expect(result.failed).toBe(false)
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      name: 'prod/db-password',
      arn: 'arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:prod/db-password-AbCdEf',
      region: 'ap-northeast-1',
      locationType: 'aws_secrets_manager',
      tags: { owner: 'alice@example.com', env: 'production' },
      rawMetadata: expect.objectContaining({
        description: 'DB password',
        createdDate: '2024-01-01T00:00:00.000Z',
        lastChangedDate: '2024-06-01T00:00:00.000Z',
        rotationEnabled: true,
      }),
    })
  })

  it('複数ページを全件取得する', async () => {
    mocks.paginateListSecretsMock.mockReturnValue(
      asyncPages([
        { SecretList: [{ Name: 'secret-1' }, { Name: 'secret-2' }] },
        { SecretList: [{ Name: 'secret-3' }] },
      ]),
    )

    const result = await fetchSecretsManagerSecrets(dummySecretsClient, 'us-east-1')

    expect(result.items.map((s) => s.name)).toEqual(['secret-1', 'secret-2', 'secret-3'])
  })

  it('Name のないエントリはスキップする', async () => {
    mocks.paginateListSecretsMock.mockReturnValue(
      asyncPages([{ SecretList: [{ ARN: 'arn:without-name' }, { Name: 'valid' }] }]),
    )

    const result = await fetchSecretsManagerSecrets(dummySecretsClient, 'us-east-1')

    expect(result.items).toHaveLength(1)
    expect(result.items[0]?.name).toBe('valid')
  })

  it('API エラー時は failed: true を返す', async () => {
    mocks.paginateListSecretsMock.mockReturnValue(
      (async function* () {
        yield await Promise.reject(new Error('AccessDenied'))
      })(),
    )

    const result = await fetchSecretsManagerSecrets(dummySecretsClient, 'us-east-1')
    // 「0 件」ではなく「取得失敗」として返し、原因も持ち帰ること
    expect(result).toEqual({ items: [], failed: true, errorMessage: 'AccessDenied', deniedByScp: false })
  })

  it.each([
    ['SCP の明示的な拒否', 'AccessDeniedException', 'is not authorized to perform: secretsmanager:ListSecrets with an explicit deny in a service control policy', true],
    ['SCP で許可していない', 'AccessDeniedException', 'because no service control policy allows the secretsmanager:ListSecrets action', true],
    ['ロールの権限不足', 'AccessDeniedException', 'because no identity-based policy allows the secretsmanager:ListSecrets action', false],
    ['権限以外のエラー', 'InternalServiceError', 'service control policy', false],
  ])('%s を見分ける', async (_label, name, message, expected) => {
    mocks.paginateListSecretsMock.mockImplementation(() => {
      throw Object.assign(new Error(message), { name })
    })
    expect((await fetchSecretsManagerSecrets(dummySecretsClient, 'us-east-1')).deniedByScp).toBe(expected)
  })
})

describe('fetchIAMUsers', () => {
  beforeEach(() => vi.clearAllMocks())

  it('IAM ユーザー一覧を取得する', async () => {
    mocks.paginateListUsersMock.mockReturnValue(
      asyncPages([
        {
          Users: [
            { UserName: 'alice', UserId: 'AIDAXXXX1', Arn: 'arn:aws:iam::123456789012:user/alice' },
            { UserName: 'bob' },
          ],
        },
        { Users: [{ UserName: 'carol', UserId: 'AIDAXXXX3' }] },
      ]),
    )

    const result = await fetchIAMUsers(dummyIamClient)

    expect(result.failed).toBe(false)
    expect(result.items).toEqual([
      { userName: 'alice', userId: 'AIDAXXXX1', arn: 'arn:aws:iam::123456789012:user/alice' },
      { userName: 'bob', userId: null, arn: null },
      { userName: 'carol', userId: 'AIDAXXXX3', arn: null },
    ])
  })

  it('API エラー時は failed: true を返す', async () => {
    mocks.paginateListUsersMock.mockReturnValue(
      (async function* () {
        yield await Promise.reject(new Error('AccessDenied'))
      })(),
    )

    const result = await fetchIAMUsers(dummyIamClient)
    expect(result).toEqual({ items: [], failed: true, errorMessage: 'AccessDenied' })
  })
})

describe('fetchIAMAccessKeys', () => {
  beforeEach(() => vi.clearAllMocks())

  it('アクセスキー一覧を DiscoveredIAMAccessKey 形式に変換して返す', async () => {
    mocks.paginateListAccessKeysMock.mockReturnValue(
      asyncPages([
        {
          AccessKeyMetadata: [
            {
              AccessKeyId: 'AKIAEXAMPLE1234567',
              UserName: 'alice',
              Status: 'Active',
              CreateDate: new Date('2024-03-01T00:00:00Z'),
            },
          ],
        },
      ]),
    )

    const result = await fetchIAMAccessKeys(iamClientWithLastUsed({}), 'alice')

    expect(result.failed).toBe(false)
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      accessKeyId: 'AKIAEXAMPLE1234567',
      userName: 'alice',
      rawMetadata: {
        accessKeyId: 'AKIAEXAMPLE1234567',
        userName: 'alice',
        status: 'Active',
        createDate: '2024-03-01T00:00:00.000Z',
      },
    })
  })

  it('最終使用日時を取得して返す', async () => {
    mocks.paginateListAccessKeysMock.mockReturnValue(
      asyncPages([{ AccessKeyMetadata: [{ AccessKeyId: 'AKIAEXAMPLE1234567', UserName: 'alice' }] }]),
    )
    const lastUsed = new Date('2026-08-01T12:00:00Z')
    const client = iamClientWithLastUsed({ AKIAEXAMPLE1234567: lastUsed })

    const result = await fetchIAMAccessKeys(client, 'alice')

    expect(result.items[0]?.lastUsedAt).toEqual(lastUsed)
    expect(result.items[0]?.lastUsedLookupFailed).toBe(false)
  })

  it('一度も使われていないキーは lastUsedAt が null になる', async () => {
    mocks.paginateListAccessKeysMock.mockReturnValue(
      asyncPages([{ AccessKeyMetadata: [{ AccessKeyId: 'AKIANEVERUSED12345', UserName: 'bob' }] }]),
    )
    const client = iamClientWithLastUsed({})

    const result = await fetchIAMAccessKeys(client, 'bob')

    expect(result.items[0]?.lastUsedAt).toBeNull()
  })

  it('最終使用日時の取得に失敗してもキー自体は返す', async () => {
    mocks.paginateListAccessKeysMock.mockReturnValue(
      asyncPages([{ AccessKeyMetadata: [{ AccessKeyId: 'AKIAEXAMPLE1234567', UserName: 'alice' }] }]),
    )
    const client = {
      send: vi.fn().mockRejectedValue(new Error('AccessDenied')),
    } as unknown as IAMClient

    const result = await fetchIAMAccessKeys(client, 'alice')

    // 権限不足で最終使用日が取れなくても、鍵の検出自体は継続する
    expect(result.failed).toBe(false)
    expect(result.items).toHaveLength(1)
    expect(result.items[0]?.lastUsedAt).toBeNull()
    // null が「未使用」ではなく「取得失敗」であることを呼び出し元へ伝える
    expect(result.items[0]?.lastUsedLookupFailed).toBe(true)
  })

  it('API エラー時は failed: true を返す', async () => {
    mocks.paginateListAccessKeysMock.mockReturnValue(
      (async function* () {
        yield await Promise.reject(new Error('AccessDenied'))
      })(),
    )

    const result = await fetchIAMAccessKeys(dummyIamClient, 'alice')
    expect(result).toEqual({ items: [], failed: true, errorMessage: 'AccessDenied' })
  })
})

describe('toFetchErrorMessage', () => {
  it('Error のメッセージを取り出す', () => {
    expect(toFetchErrorMessage(new Error('Could not load credentials from any providers'))).toBe(
      'Could not load credentials from any providers',
    )
  })

  it('Error 以外も文字列化する', () => {
    expect(toFetchErrorMessage('plain string')).toBe('plain string')
  })

  it('改行や連続空白を 1 つのスペースに畳む', () => {
    expect(toFetchErrorMessage(new Error('line one\n\n  line two'))).toBe('line one line two')
  })

  it('長すぎるメッセージは切り詰める（error_message カラムを溢れさせない）', () => {
    const result = toFetchErrorMessage(new Error('a'.repeat(500)))

    expect(result).toHaveLength(203)
    expect(result.endsWith('...')).toBe(true)
  })
})
