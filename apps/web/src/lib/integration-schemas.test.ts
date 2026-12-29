import { describe, it, expect } from 'vitest'
import {
  GCP_PROJECT_ID_MAX_LENGTH,
  INTEGRATION_CONFIG_ALLOWED_KEYS,
  awsIntegrationConfigSchema,
  credentialSchema,
  integrationConfigSchema,
  integrationDisplayNameSchema,
  issueRepositorySchema,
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
      regions: ['ap-northeast-1'],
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
  it('有効なロール ARN とリージョンを受け付け、前後の空白と重複を落とす', () => {
    const result = awsIntegrationConfigSchema.parse({
      roleArn: ' arn:aws:iam::123456789012:role/seiton-scanner ',
      regions: [' ap-northeast-1 ', 'us-east-1', 'ap-northeast-1'],
    })
    expect(result).toEqual({
      roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
      regions: ['ap-northeast-1', 'us-east-1'],
    })
  })

  it('すべてのリージョンの指定を受け付ける', () => {
    const input = { roleArn: 'arn:aws:iam::123456789012:role/x', regions: 'all' }
    expect(awsIntegrationConfigSchema.parse(input)).toEqual(input)
    expect(integrationConfigSchema.safeParse(input).success).toBe(true)
  })

  it('パス付きロール名や GovCloud パーティションも受け付ける', () => {
    expect(
      awsIntegrationConfigSchema.safeParse({
        roleArn: 'arn:aws-us-gov:iam::123456789012:role/path/to/seiton-scanner',
        regions: ['us-gov-west-1'],
      }).success,
    ).toBe(true)
  })

  it.each([
    ['ARN でない文字列', { roleArn: 'not-an-arn', regions: ['ap-northeast-1'] }],
    ['role 以外のリソース', { roleArn: 'arn:aws:iam::123456789012:user/alice', regions: ['ap-northeast-1'] }],
    ['アカウント ID が 12 桁でない', { roleArn: 'arn:aws:iam::1234:role/x', regions: ['ap-northeast-1'] }],
    ['リージョンの形式が不正', { roleArn: 'arn:aws:iam::123456789012:role/x', regions: ['Tokyo'] }],
    ['all 以外の文字列', { roleArn: 'arn:aws:iam::123456789012:role/x', regions: 'ap-northeast-1' }],
    ['一部のリージョンの形式が不正', { roleArn: 'arn:aws:iam::123456789012:role/x', regions: ['ap-northeast-1', 'Tokyo'] }],
    ['リージョンが 0 件', { roleArn: 'arn:aws:iam::123456789012:role/x', regions: [] }],
    ['未入力', { roleArn: '', regions: [''] }],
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

describe('credentialSchema (gcp)', () => {
  const key = {
    type: 'gcp',
    authMethod: 'service_account_key',
    serviceAccountKeyJson: '{"type":"service_account"}',
  }

  it('キー方式 + プロジェクト範囲を受理する', () => {
    const result = credentialSchema.safeParse({ ...key, scope: 'project', projectId: 'my-project' })
    expect(result.success).toBe(true)
  })

  it('キーレス方式 + 組織範囲を受理する', () => {
    const result = credentialSchema.safeParse({
      type: 'gcp',
      authMethod: 'impersonation',
      scope: 'organization',
      organizationId: '123456789012',
    })
    expect(result.success).toBe(true)
  })

  it('キーレス方式では SA メールを受け取らない（未知のキーは落とす）', () => {
    const result = credentialSchema.safeParse({
      type: 'gcp',
      authMethod: 'impersonation',
      scope: 'project',
      projectId: 'my-project',
      serviceAccountEmail: 'attacker@other-tenant.iam.gserviceaccount.com',
    })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data).not.toHaveProperty('serviceAccountEmail')
  })

  it('スキャン範囲を両方指定しても scope 側の 1 つだけが残る', () => {
    const result = credentialSchema.safeParse({
      ...key,
      scope: 'project',
      projectId: 'my-project',
      organizationId: '123456789012',
    })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data).not.toHaveProperty('organizationId')
  })

  it.each([
    ['scope がない', { ...key }],
    ['scope=project で projectId が空', { ...key, scope: 'project', projectId: '' }],
    ['scope=organization で organizationId が数値でない', { ...key, scope: 'organization', organizationId: 'my-org' }],
    ['authMethod がない', { type: 'gcp', scope: 'project', projectId: 'p', serviceAccountKeyJson: '{}' }],
    ['キー方式でキーが空', { ...key, serviceAccountKeyJson: '', scope: 'project', projectId: 'p' }],
  ])('不正な組み合わせ（%s）は弾く', (_label, input) => {
    expect(credentialSchema.safeParse(input).success).toBe(false)
  })

  it('プロジェクト ID の長さ上限を超える入力は弾く', () => {
    const result = credentialSchema.safeParse({
      ...key,
      scope: 'project',
      projectId: 'p'.repeat(GCP_PROJECT_ID_MAX_LENGTH + 1),
    })
    expect(result.success).toBe(false)
  })
})

describe('issueRepositorySchema', () => {
  it.each(['my-org/tasks', 'o/r', 'my_emu-org/.github', ' my-org/tasks '])('%j を受け付ける', (value) => {
    expect(issueRepositorySchema.safeParse(value).success).toBe(true)
  })

  it.each([
    '',
    'tasks',
    'my-org/',
    'my-org/a/b',
    'my-org/..',
    'my-org/.',
    '../tasks',
    'my-org/a?b=c',
    'my-org/a#b',
    'my-org/a%2Fb',
    'https://github.com/my-org/tasks',
    'my-org/tasks\nx',
  ])('%j は断る', (value) => {
    expect(issueRepositorySchema.safeParse(value).success).toBe(false)
  })
})

describe('Issue 用の App ID', () => {
  const parse = (appId: string) =>
    credentialSchema.safeParse({ type: 'github_issues', appId, privateKey: 'key', installationId: 1 })

  it('前後の空白を落として受け付ける', () => {
    expect(parse(' 123456 ')).toMatchObject({ success: true, data: { appId: '123456' } })
  })

  // Client ID でも GitHub の認証は通るが、App が作った Issue を見分けられなくなる
  it.each(['Iv1.0123456789abcdef', '', '12a', '1'.repeat(21)])('数字ではない・長すぎる %j は断る', (appId) => {
    expect(parse(appId).success).toBe(false)
  })
})
