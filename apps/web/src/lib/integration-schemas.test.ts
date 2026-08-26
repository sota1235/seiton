import { describe, it, expect } from 'vitest'
import {
  INTEGRATION_CONFIG_ALLOWED_KEYS,
  awsIntegrationConfigSchema,
  integrationConfigSchema,
  integrationDisplayNameSchema,
  normalizeOnePasswordIntegrationConfig,
} from './integration-schemas'

describe('integrationConfigSchema', () => {
  it('許可リストと同じキーだけを定義している', () => {
    const schemaKeys = Object.keys(integrationConfigSchema.shape).sort()
    expect(schemaKeys).toEqual([...INTEGRATION_CONFIG_ALLOWED_KEYS].sort())
  })

  it('空オブジェクトを受け付ける', () => {
    expect(integrationConfigSchema.safeParse({}).success).toBe(true)
  })

  it('許可リストのキーを受け付ける', () => {
    const result = integrationConfigSchema.safeParse({
      appId: '123456',
      installationId: 789,
      clientEmail: 'scanner@proj.iam.gserviceaccount.com',
      clientId: '101308040572104320377',
      projectId: 'proj-1',
      gcpOrganizationId: '999',
      cloudflareAccountId: '0123456789abcdef0123456789abcdef',
      roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
      region: 'ap-northeast-1',
    })
    expect(result.success).toBe(true)
  })

  it.each([
    ['privateKey', { privateKey: '-----BEGIN RSA PRIVATE KEY-----' }],
    ['serviceAccountKeyJson', { serviceAccountKeyJson: '{"private_key":"x"}' }],
    ['apiToken', { apiToken: 'super-secret-token' }],
    ['任意のキー', { arbitrary: 'value' }],
  ])('許可リスト外のキー（%s）は拒否する', (_label, input) => {
    expect(integrationConfigSchema.safeParse(input).success).toBe(false)
  })
})

describe('awsIntegrationConfigSchema', () => {
  it('有効なロール ARN とリージョンを受け付け、前後の空白を落とす', () => {
    const result = awsIntegrationConfigSchema.parse({
      roleArn: ' arn:aws:iam::123456789012:role/seiton-scanner ',
      region: ' ap-northeast-1 ',
    })
    expect(result).toEqual({
      roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
      region: 'ap-northeast-1',
    })
  })

  it('パス付きロール名や GovCloud パーティションも受け付ける', () => {
    expect(
      awsIntegrationConfigSchema.safeParse({
        roleArn: 'arn:aws-us-gov:iam::123456789012:role/path/to/seiton-scanner',
        region: 'us-gov-west-1',
      }).success,
    ).toBe(true)
  })

  it.each([
    ['ARN でない文字列', { roleArn: 'not-an-arn', region: 'ap-northeast-1' }],
    ['role 以外のリソース', { roleArn: 'arn:aws:iam::123456789012:user/alice', region: 'ap-northeast-1' }],
    ['アカウント ID が 12 桁でない', { roleArn: 'arn:aws:iam::1234:role/x', region: 'ap-northeast-1' }],
    ['リージョンの形式が不正', { roleArn: 'arn:aws:iam::123456789012:role/x', region: 'Tokyo' }],
    ['未入力', { roleArn: '', region: '' }],
  ])('%s は拒否する', (_label, input) => {
    expect(awsIntegrationConfigSchema.safeParse(input).success).toBe(false)
  })
})

describe('normalizeOnePasswordIntegrationConfig', () => {
  it('同期タグ・アカウント URL を正規化して返す', () => {
    expect(
      normalizeOnePasswordIntegrationConfig({
        onepasswordSyncTag: '  nhi-audit ',
        onepasswordAccountUrl: 'my.1password.com/vaults/x',
      }),
    ).toEqual({
      ok: true,
      config: { onepasswordSyncTag: 'nhi-audit', onepasswordAccountUrl: 'https://my.1password.com' },
    })
  })

  it('同期タグ未入力（省略・null・空文字）は既定値 seiton にフォールバックする', () => {
    for (const config of [{}, { onepasswordSyncTag: null }, { onepasswordSyncTag: '' }]) {
      const result = normalizeOnePasswordIntegrationConfig(config)
      expect(result).toMatchObject({ ok: true, config: { onepasswordSyncTag: 'seiton' } })
    }
  })

  it('アカウント URL 未入力は null（config_url なし）になる', () => {
    const result = normalizeOnePasswordIntegrationConfig({})
    expect(result).toMatchObject({ ok: true, config: { onepasswordAccountUrl: null } })
  })

  it.each([
    ['文字列でないタグ', { onepasswordSyncTag: 123 }],
    ['長すぎるタグ', { onepasswordSyncTag: 'a'.repeat(101) }],
    ['空白のみのタグ', { onepasswordSyncTag: '   ' }],
  ])('%s はエラーメッセージ付きで拒否する', (_label, config) => {
    const result = normalizeOnePasswordIntegrationConfig(config)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('同期タグ')
  })

  it.each([
    ['https 以外の URL', { onepasswordAccountUrl: 'http://my.1password.com' }],
    ['URL でない値', { onepasswordAccountUrl: 'not a url' }],
    ['文字列でない値', { onepasswordAccountUrl: 42 }],
  ])('%s はエラーメッセージ付きで拒否する', (_label, config) => {
    const result = normalizeOnePasswordIntegrationConfig(config)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('アカウント URL')
  })
})

describe('integrationDisplayNameSchema', () => {
  it('前後の空白を除去する', () => {
    expect(integrationDisplayNameSchema.parse('  GitHub  ')).toBe('GitHub')
  })

  it.each(['', '   ', 'a'.repeat(201)])('不正な表示名（長さ %s）を拒否する', (input) => {
    expect(integrationDisplayNameSchema.safeParse(input).success).toBe(false)
  })

  it('200 文字ちょうどは受け付ける', () => {
    expect(integrationDisplayNameSchema.safeParse('a'.repeat(200)).success).toBe(true)
  })
})
