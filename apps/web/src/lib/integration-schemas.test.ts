import { describe, it, expect } from 'vitest'
import {
  INTEGRATION_CONFIG_ALLOWED_KEYS,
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
