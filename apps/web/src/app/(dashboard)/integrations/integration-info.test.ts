import { describe, expect, it } from 'vitest'
import {
  extractCloudflareInfoFromConfig,
  extractGCPInfoFromConfig,
  extractGitHubInfoFromConfig,
  extractIntegrationInfo,
  extractOnePasswordInfoFromConfig,
} from './integration-info'

describe('extractCloudflareInfoFromConfig', () => {
  it('cloudflareAccountId を抽出する', () => {
    expect(
      extractCloudflareInfoFromConfig({ cloudflareAccountId: '0123456789abcdef0123456789abcdef' }),
    ).toEqual({ accountId: '0123456789abcdef0123456789abcdef' })
  })

  it.each([
    ['キーが無い', {}],
    ['文字列でない', { cloudflareAccountId: 123 }],
    ['null', { cloudflareAccountId: null }],
  ])('accountId が取れない場合（%s）は null を返す', (_label, config) => {
    expect(extractCloudflareInfoFromConfig(config as Record<string, unknown>)).toBeNull()
  })
})

describe('extractGitHubInfoFromConfig', () => {
  it('appId / installationId を文字列に揃えて抽出する', () => {
    expect(extractGitHubInfoFromConfig({ appId: 123456, installationId: '789' })).toEqual({
      appId: '123456',
      installationId: '789',
    })
  })

  it('どちらも無い場合は null を返す', () => {
    expect(extractGitHubInfoFromConfig({})).toBeNull()
  })
})

describe('extractGCPInfoFromConfig', () => {
  it('SA メールアドレス・プロジェクト・組織 ID を抽出する', () => {
    expect(
      extractGCPInfoFromConfig({
        clientEmail: 'scanner@proj.iam.gserviceaccount.com',
        clientId: '101308040572104320377',
        projectId: 'proj-1',
        gcpOrganizationId: '999',
        gcpAuthMethod: 'service_account_key',
      }),
    ).toEqual({
      organizationId: '999',
      organizationDisplayName: null,
      projectId: 'proj-1',
      authMethod: 'service_account_key',
      serviceAccountEmail: 'scanner@proj.iam.gserviceaccount.com',
      serviceAccountUniqueId: '101308040572104320377',
    })
  })

  it('表示に使う値がひとつも無い場合は null を返す', () => {
    expect(extractGCPInfoFromConfig({ clientId: 'only-client-id' })).toBeNull()
  })
})

describe('extractOnePasswordInfoFromConfig', () => {
  it('同期タグとアカウント URL を抽出する', () => {
    expect(
      extractOnePasswordInfoFromConfig({
        onepasswordSyncTag: 'seiton',
        onepasswordAccountUrl: 'https://my.1password.com',
      }),
    ).toEqual({ syncTag: 'seiton', accountUrl: 'https://my.1password.com' })
  })

  it('片方だけでも抽出し、空文字・非文字列は落とす', () => {
    expect(
      extractOnePasswordInfoFromConfig({ onepasswordSyncTag: 'seiton', onepasswordAccountUrl: '' }),
    ).toEqual({ syncTag: 'seiton', accountUrl: null })
    expect(
      extractOnePasswordInfoFromConfig({ onepasswordSyncTag: 123, onepasswordAccountUrl: 'https://my.1password.com' }),
    ).toEqual({ syncTag: null, accountUrl: 'https://my.1password.com' })
  })

  it('表示に使う値がひとつも無い場合は null を返す', () => {
    expect(extractOnePasswordInfoFromConfig({})).toBeNull()
  })
})

describe('extractIntegrationInfo', () => {
  it('種別に対応する抽出関数だけを呼び、他のキーは null にする', () => {
    const github = extractIntegrationInfo('github', { appId: '123', installationId: 456 })
    expect(github).toEqual({
      gitHubInfo: { appId: '123', installationId: '456' },
      gcpInfo: null,
      cloudflareInfo: null,
      awsInfo: null,
      onePasswordInfo: null,
      devinInfo: null,
      anthropicInfo: null,
      gitHubIssuesInfo: null,
    })

    const aws = extractIntegrationInfo('aws', { roleArn: 'arn:aws:iam::1:role/x', regions: ['ap-northeast-1'] })
    expect(aws.awsInfo).toEqual({ roleArn: 'arn:aws:iam::1:role/x', regions: ['ap-northeast-1'] })
    expect(aws.gitHubInfo).toBeNull()
    // 複数リージョンに対応する前の接続
    expect(extractIntegrationInfo('aws', { roleArn: 'arn:aws:iam::1:role/x', region: 'us-east-1' }).awsInfo?.regions).toEqual(['us-east-1'])
  })

  it('Devin は組織の指定・Enterprise 全体・未保存を区別する', () => {
    expect(extractIntegrationInfo('devin', { devinOrganizationId: 'org-abc' }).devinInfo).toEqual({ organizationId: 'org-abc' })
    expect(extractIntegrationInfo('devin', { devinOrganizationId: null }).devinInfo).toEqual({ organizationId: null })
    expect(extractIntegrationInfo('devin', {}).devinInfo).toBeNull()
  })

  it('Claude はキーレスのときだけ表示情報を返す', () => {
    const ids = { clientEmail: 'tenant-abc@p.iam.gserviceaccount.com', anthropicOrganizationId: 'org', anthropicFederationRuleId: 'fdrl_1' }
    expect(extractIntegrationInfo('anthropic', { anthropicAuthMethod: 'workload_identity', ...ids }).anthropicInfo).toEqual({
      organizationId: 'org',
      federationRuleId: 'fdrl_1',
      serviceAccountEmail: 'tenant-abc@p.iam.gserviceaccount.com',
    })
    expect(extractIntegrationInfo('anthropic', { anthropicAuthMethod: 'admin_api_key' }).anthropicInfo).toBeNull()
  })

  it('表示情報を持たない種別や未知の種別ではすべて null', () => {
    expect(extractIntegrationInfo('anthropic', { appId: '123' })).toEqual({
      gitHubInfo: null,
      gcpInfo: null,
      cloudflareInfo: null,
      awsInfo: null,
      onePasswordInfo: null,
      devinInfo: null,
      anthropicInfo: null,
      gitHubIssuesInfo: null,
    })
  })

  it('GitHub Issues は App と作成先のリポジトリを出す', () => {
    const config = { appId: '123', installationId: 456, issueRepository: 'my-org/tasks' }
    expect(extractIntegrationInfo('github_issues', config)).toMatchObject({
      gitHubInfo: null,
      gitHubIssuesInfo: { appId: '123', installationId: '456', repository: 'my-org/tasks' },
    })
  })
})
