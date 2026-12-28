import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { AccountClient } from '@aws-sdk/client-account'
import { IAMClient } from '@aws-sdk/client-iam'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { createIntegrationFixture, credentialHints, locationPaths, type IntegrationFixture } from './integration-test-fixture'
import { createScanLogCollector } from './scan-log-collector'

/**
 * AWS スキャナの実 DB 統合テスト。
 * AWS の API の応答だけをモックし、取得する関数と DB への反映は本物を通す。
 * 取得の失敗で、台帳の Location やアクセスキーが「消えた」と扱われないことを確かめる。
 */

const state = vi.hoisted(() => ({
  /** ロールの信頼ポリシーが条件にしている ExternalId */
  trustedExternalId: '',
  /** 有効なリージョン -> シークレット名 */
  secrets: {} as Record<string, string[]>,
  /** IAM ユーザー名 -> アクセスキー ID */
  users: {} as Record<string, string[]>,
  /** 失敗させる取得（「種別:対象」） */
  failures: new Map<string, Error>(),
}))

vi.mock('@aws-sdk/credential-providers', () => ({
  fromTemporaryCredentials:
    ({ params }: { params: { ExternalId: string } }) =>
    async () => {
      if (params.ExternalId !== state.trustedExternalId) {
        throw Object.assign(new Error('not authorized to perform sts:AssumeRole (itest)'), { name: 'AccessDenied' })
      }
      return { accessKeyId: 'itest', secretAccessKey: 'itest' }
    },
  fromWebToken: () => {
    throw new Error('Unexpected fromWebToken in integration test')
  },
}))

const { scanAWSIntegration } = await import('./aws')

type FakeCommand = { constructor: { name: string }; input: { UserName?: string } }

function respond(command: FakeCommand, region: string): unknown {
  const name = command.constructor.name
  const userName = command.input.UserName ?? ''
  const target = { ListSecretsCommand: region, ListAccessKeysCommand: userName }[name]
  const error = state.failures.get(target === undefined ? name : `${name}:${target}`)
  if (error) throw error

  switch (name) {
    case 'ListRegionsCommand':
      return { Regions: Object.keys(state.secrets).map((RegionName) => ({ RegionName })) }
    case 'ListSecretsCommand':
      return { SecretList: (state.secrets[region] ?? []).map((Name) => ({ Name })) }
    case 'ListUsersCommand':
      return { Users: Object.keys(state.users).map((UserName) => ({ UserName })) }
    case 'ListAccessKeysCommand':
      return { AccessKeyMetadata: (state.users[userName] ?? []).map((AccessKeyId) => ({ AccessKeyId, Status: 'Active' })) }
    case 'GetAccessKeyLastUsedCommand':
      return {}
    default:
      throw new Error(`Unexpected command in integration test: ${name}`)
  }
}

const denied = (message = 'access denied (itest)') => Object.assign(new Error(message), { name: 'AccessDeniedException' })

const scan = ({ integrationId, organizationId }: IntegrationFixture) =>
  scanAWSIntegration(integrationId, organizationId, createScanLogCollector())

describe('scanAWSIntegration（実 DB）', () => {
  let fixture: IntegrationFixture

  beforeEach(async () => {
    for (const client of [AccountClient, IAMClient, SecretsManagerClient]) {
      vi.spyOn(client.prototype, 'send').mockImplementation(async function (
        this: { config: { region: () => Promise<string> } },
        command: unknown,
      ) {
        return respond(command as FakeCommand, await this.config.region())
      } as never)
    }
    state.secrets = { 'us-east-1': ['us-1', 'us-2'], 'ap-northeast-1': ['ap-1', 'ap-2'] }
    state.users = { alice: ['AKIA-ALICE'], bob: ['AKIA-BOB'] }
    state.failures.clear()

    fixture = await createIntegrationFixture('aws', { roleArn: 'arn:aws:iam::123456789012:role/itest', regions: 'all' })
    state.trustedExternalId = fixture.organizationId
    await scan(fixture)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    ['権限不足', denied()],
    ['SCP による禁止', denied('explicit deny in a service control policy (itest)')],
  ])('消えたシークレットだけをアーカイブし、取得に失敗したリージョンの Location は残す（%s）', async (_label, error) => {
    state.secrets = { 'us-east-1': ['us-1'], 'ap-northeast-1': ['ap-1'] }
    state.failures.set('ListSecretsCommand:ap-northeast-1', error)

    expect((await scan(fixture)).deleted).toBe(1)
    expect(await locationPaths(fixture)).toEqual({
      active: ['ap-northeast-1/ap-1', 'ap-northeast-1/ap-2', 'us-east-1/us-1'],
      archived: ['us-east-1/us-2'],
    })

    // 取得できるようになれば、消えていたものをアーカイブする
    state.failures.clear()
    await scan(fixture)
    expect((await locationPaths(fixture)).archived).toEqual(['ap-northeast-1/ap-2', 'us-east-1/us-2'])
  })

  it.each([
    ['リージョンの一覧', ['ListRegionsCommand'], 'リージョンの一覧を取得できませんでした'],
    ['IAM ユーザーの一覧', ['ListUsersCommand'], 'IAM (ListUsers)'],
    [
      'すべてのリージョンのシークレット',
      ['ListSecretsCommand:us-east-1', 'ListSecretsCommand:ap-northeast-1'],
      'Secrets Manager (ListSecrets, us-east-1)',
    ],
  ])('%sを取得できなければ、DB を触らずに中止する', async (_label, failures, message) => {
    for (const key of failures) state.failures.set(key, denied())

    await expect(scan(fixture)).rejects.toThrow(message)

    expect((await locationPaths(fixture)).archived).toEqual([])
    expect((await credentialHints(fixture)).missing).toEqual([])
  })

  it('アクセスキーを取得できないユーザーがいる回は、どのキーも発行元で消えたと記録しない', async () => {
    state.users = { alice: [], bob: [] }
    state.failures.set('ListAccessKeysCommand:bob', denied())

    await scan(fixture)
    expect(await credentialHints(fixture)).toEqual({ present: ['AKIA-ALICE', 'AKIA-BOB'], missing: [] })

    state.failures.clear()
    await scan(fixture)
    expect(await credentialHints(fixture)).toEqual({ present: [], missing: ['AKIA-ALICE', 'AKIA-BOB'] })
  })
})
