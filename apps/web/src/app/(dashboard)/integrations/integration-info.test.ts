import { describe, expect, it } from 'vitest'
import {
  extractCloudflareInfoFromConfig,
  extractGCPInfoFromConfig,
  extractGitHubInfoFromConfig,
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
