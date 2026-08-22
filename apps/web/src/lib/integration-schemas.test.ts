import { describe, it, expect } from 'vitest'
import {
  INTEGRATION_CONFIG_ALLOWED_KEYS,
  awsIntegrationConfigSchema,
  integrationConfigSchema,
  integrationDisplayNameSchema,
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
