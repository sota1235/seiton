import { describe, expect, it } from 'vitest'
import { buildIntegrationSummary, gcpAuthMethodLabel, usesStoredCredential } from './integration-summary'

describe('buildIntegrationSummary', () => {
  it('先頭は種別名になる（表示情報がなくても種別だけは出る）', () => {
    expect(buildIntegrationSummary('anthropic', {})).toEqual([{ text: 'Claude' }])
    expect(buildIntegrationSummary('github', { gitHubInfo: null })).toEqual([{ text: 'GitHub' }])
  })

  it('未知の種別は type をそのまま表示する', () => {
    expect(buildIntegrationSummary('unknown', {})).toEqual([{ text: 'unknown' }])
  })

  it('GitHub は App ID / Installation ID を並べる', () => {
    expect(
      buildIntegrationSummary('github', { gitHubInfo: { appId: '123', installationId: '456' } }),
    ).toEqual([{ text: 'GitHub' }, { text: 'App ID 123' }, { text: 'Installation ID 456' }])
  })

  it('Google Cloud は認証方式と Organization（なければ Project）を出す', () => {
    const base = {
      organizationId: null,
      organizationDisplayName: null,
      projectId: 'my-project',
      serviceAccountEmail: 'sa@my-project.iam.gserviceaccount.com',
      serviceAccountUniqueId: null,
      authMethod: 'impersonation',
    }
    expect(buildIntegrationSummary('gcp', { gcpInfo: base })).toEqual([
      { text: 'Google Cloud' },
      { text: 'キーレス' },
      { text: 'Project my-project' },
    ])
    expect(
      buildIntegrationSummary('gcp', {
        gcpInfo: { ...base, organizationId: '7617', organizationDisplayName: 'My Company', authMethod: null },
      }),
    ).toEqual([{ text: 'Google Cloud' }, { text: 'Organization My Company' }])
  })

  it('AWS はロール連携である旨とリージョンを出す', () => {
    expect(buildIntegrationSummary('aws', { awsInfo: { roleArn: 'arn:aws:iam::1:role/x', regions: ['ap-northeast-1'] } })).toEqual([
      { text: 'AWS' },
      { text: 'IAM ロール連携' },
      { text: 'ap-northeast-1' },
    ])
    expect(
      buildIntegrationSummary('aws', { awsInfo: { roleArn: null, regions: ['ap-northeast-1', 'us-east-1'] } }).at(-1),
    ).toEqual({ text: 'ap-northeast-1, us-east-1' })
    // 一覧の行が長くならないよう、3 つ以上は数だけにする
    expect(
      buildIntegrationSummary('aws', { awsInfo: { roleArn: null, regions: ['ap-northeast-1', 'us-east-1', 'eu-west-1'] } }).at(-1),
    ).toEqual({ text: '3 リージョン' })
    expect(buildIntegrationSummary('aws', { awsInfo: { roleArn: null, regions: 'all' } }).at(-1)).toEqual({
      text: 'すべてのリージョン',
    })
    expect(buildIntegrationSummary('aws', { awsInfo: null })).toEqual([{ text: 'AWS' }, { text: 'IAM ロール連携' }])
  })

  it('Cloudflare は Account ID を出す', () => {
    expect(buildIntegrationSummary('cloudflare', { cloudflareInfo: { accountId: 'abc' } })).toEqual([
      { text: 'Cloudflare' },
      { text: 'Account ID abc' },
    ])
  })

  it('1Password は同期タグと、未承認の同期候補があればその件数を強調して出す', () => {
    const info = { onePasswordInfo: { syncTag: 'seiton', accountUrl: null } }
    expect(buildIntegrationSummary('onepassword', info)).toEqual([
      { text: '1Password' },
      { text: '同期タグ seiton' },
    ])
    expect(buildIntegrationSummary('onepassword', info, { onePasswordPendingCount: 3 })).toEqual([
      { text: '1Password' },
      { text: '同期タグ seiton' },
      { text: '同期候補 3 件', emphasis: true },
    ])
  })
})

describe('buildIntegrationSummary (devin)', () => {
  it('スキャン範囲を並べる', () => {
    expect(
      buildIntegrationSummary('anthropic', {
        anthropicInfo: { organizationId: 'org', federationRuleId: 'fdrl_1', serviceAccountEmail: null },
      }),
    ).toEqual([{ text: 'Claude' }, { text: 'キーレス' }])
    expect(buildIntegrationSummary('devin', { devinInfo: { organizationId: 'org-abc' } })).toEqual([
      { text: 'Devin' },
      { text: 'Organization ID org-abc' },
    ])
    expect(buildIntegrationSummary('devin', { devinInfo: { organizationId: null } })).toEqual([
      { text: 'Devin' },
      { text: 'Enterprise 全体' },
    ])
  })
})

describe('gcpAuthMethodLabel', () => {
  it('方式ごとのラベルを返し、未知・未設定は null', () => {
    expect(gcpAuthMethodLabel('impersonation')).toBe('キーレス')
    expect(gcpAuthMethodLabel('service_account_key')).toBe('サービスアカウントキー')
    expect(gcpAuthMethodLabel(null)).toBeNull()
    expect(gcpAuthMethodLabel('other')).toBeNull()
  })
})

describe('usesStoredCredential', () => {
  it('AWS だけがキーを預からない', () => {
    expect(usesStoredCredential('aws')).toBe(false)
    for (const type of ['github', 'gcp', 'cloudflare', 'onepassword', 'anthropic', 'openai', 'devin']) {
      expect(usesStoredCredential(type)).toBe(true)
    }
  })
})
