import { describe, it, expect } from 'vitest'
import {
  extractPublicIntegrationConfig,
  PUBLIC_INTEGRATION_CONFIG_KEYS,
} from './public-config'
import type { CredentialPayload } from './types'

const SA_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\nsuper-secret-sa-key\n-----END PRIVATE KEY-----\n'
const GH_PRIVATE_KEY = '-----BEGIN RSA PRIVATE KEY-----\nsuper-secret-gh-key\n-----END RSA PRIVATE KEY-----\n'

const gcpCredential: CredentialPayload = {
  type: 'gcp',
  serviceAccountKeyJson: JSON.stringify({
    type: 'service_account',
    project_id: 'proj-from-key',
    private_key: SA_PRIVATE_KEY,
    private_key_id: 'key-id-123',
    client_email: 'scanner@proj.iam.gserviceaccount.com',
    client_id: '101308040572104320377',
  }),
  organizationId: '123456789012',
  projectId: null,
}

const githubCredential: CredentialPayload = {
  type: 'github',
  appId: '123456',
  privateKey: GH_PRIVATE_KEY,
  installationId: 78901234,
  method: 'private_key',
}

const CF_API_TOKEN = 'super-secret-cloudflare-api-token-value0'

const cloudflareCredential: CredentialPayload = {
  type: 'cloudflare',
  apiToken: CF_API_TOKEN,
  accountId: '0123456789abcdef0123456789abcdef',
}

const ANTHROPIC_ADMIN_API_KEY = `sk-ant-admin01-${'S'.repeat(60)}`

const anthropicCredential: CredentialPayload = {
  type: 'anthropic',
  adminApiKey: ANTHROPIC_ADMIN_API_KEY,
}

const OPENAI_ADMIN_API_KEY = `sk-admin-${'S'.repeat(60)}`

const openaiCredential: CredentialPayload = {
  type: 'openai',
  adminApiKey: OPENAI_ADMIN_API_KEY,
}

const DEVIN_API_KEY = `cog_${'S'.repeat(40)}`

const devinCredential: CredentialPayload = {
  type: 'devin',
  apiKey: DEVIN_API_KEY,
  organizationId: 'org-abc123',
}

describe('extractPublicIntegrationConfig', () => {
  it('GCP の非秘密情報のみを抽出する', () => {
    expect(extractPublicIntegrationConfig(gcpCredential)).toEqual({
      clientEmail: 'scanner@proj.iam.gserviceaccount.com',
      clientId: '101308040572104320377',
      projectId: 'proj-from-key',
      gcpOrganizationId: '123456789012',
      gcpAuthMethod: 'service_account_key',
    })
  })

  it('GCP キーレス方式（impersonation）はテナント SA のメールアドレスを公開する', () => {
    expect(
      extractPublicIntegrationConfig({
        type: 'gcp',
        authMethod: 'impersonation',
        serviceAccountEmail: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
        organizationId: '123456789012',
        projectId: null,
      }),
    ).toEqual({
      clientEmail: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
      // キー方式からの切り替えで旧キーの clientId が config に残らないよう null を明示する
      clientId: null,
      projectId: null,
      gcpOrganizationId: '123456789012',
      gcpAuthMethod: 'impersonation',
    })
  })

  it('GCP は入力された projectId を SA キー内の project_id より優先する', () => {
    const result = extractPublicIntegrationConfig({
      ...gcpCredential,
      type: 'gcp',
      projectId: 'proj-explicit',
    })
    expect(result.projectId).toBe('proj-explicit')
  })

  // JSON としては妥当でもオブジェクトでない入力（"null" / "[]" / 数値）で
  // プロパティ参照が TypeError にならないことを確認する
  it.each(['not-a-json', 'null', '[]', '123', '"string"'])(
    'GCP の SA キー JSON が %s でもフォーム入力値を返す',
    (serviceAccountKeyJson) => {
      const result = extractPublicIntegrationConfig({
        type: 'gcp',
        serviceAccountKeyJson,
        organizationId: '999',
        projectId: 'proj-explicit',
      })
      expect(result).toEqual({
        clientEmail: null,
        clientId: null,
        projectId: 'proj-explicit',
        gcpOrganizationId: '999',
        // authMethod 欠落の既存レコードはキー方式として扱う（後方互換）
        gcpAuthMethod: 'service_account_key',
      })
    },
  )

  it('GitHub の非秘密情報のみを抽出する', () => {
    expect(extractPublicIntegrationConfig(githubCredential)).toEqual({
      appId: '123456',
      installationId: 78901234,
    })
  })

  it('Cloudflare の非秘密情報のみを抽出する', () => {
    expect(extractPublicIntegrationConfig(cloudflareCredential)).toEqual({
      cloudflareAccountId: '0123456789abcdef0123456789abcdef',
    })
  })

  it('OpenAI は公開できる情報を持たないため空を返す', () => {
    expect(extractPublicIntegrationConfig(openaiCredential)).toEqual({})
  })

  it('Anthropic の Admin API Key 方式は、キーレスの値を null で消す（authMethod のない既存レコードも同じ）', () => {
    expect(extractPublicIntegrationConfig(anthropicCredential)).toEqual({
      anthropicAuthMethod: 'admin_api_key',
      clientEmail: null,
      anthropicOrganizationId: null,
      anthropicFederationRuleId: null,
    })
  })

  it('Anthropic のキーレス方式は、認証方式と 3 つの ID を出す', () => {
    expect(
      extractPublicIntegrationConfig({
        type: 'anthropic',
        authMethod: 'workload_identity',
        serviceAccountEmail: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
        anthropicOrganizationId: '12345678-90ab-cdef-1234-567890abcdef',
        federationRuleId: 'fdrl_01AbCdEfGhIjKlMnOpQrStUv',
      }),
    ).toEqual({
      anthropicAuthMethod: 'workload_identity',
      clientEmail: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
      anthropicOrganizationId: '12345678-90ab-cdef-1234-567890abcdef',
      anthropicFederationRuleId: 'fdrl_01AbCdEfGhIjKlMnOpQrStUv',
    })
  })

  it('Devin はスキャン範囲だけを抽出し、Enterprise 全体なら null を明示する', () => {
    expect(extractPublicIntegrationConfig(devinCredential)).toEqual({ devinOrganizationId: 'org-abc123' })
    expect(extractPublicIntegrationConfig({ ...devinCredential, organizationId: null })).toEqual({
      devinOrganizationId: null,
    })
  })

  it.each([
    ['gcp', gcpCredential, SA_PRIVATE_KEY],
    ['github', githubCredential, GH_PRIVATE_KEY],
    ['cloudflare', cloudflareCredential, CF_API_TOKEN],
    ['anthropic', anthropicCredential, ANTHROPIC_ADMIN_API_KEY],
    ['openai', openaiCredential, OPENAI_ADMIN_API_KEY],
    ['devin', devinCredential, DEVIN_API_KEY],
  ] as const)('%s: 秘密鍵は戻り値に一切含まれない', (_type, credential, secret) => {
    const serialized = JSON.stringify(extractPublicIntegrationConfig(credential))
    expect(serialized).not.toContain(secret)
    expect(serialized).not.toContain('PRIVATE KEY')
    expect(serialized).not.toContain('key-id-123')
    expect(serialized).not.toContain('serviceAccountKeyJson')
    expect(serialized).not.toContain('privateKey')
    expect(serialized).not.toContain('apiToken')
    expect(serialized).not.toContain('adminApiKey')
  })

  it.each([
    ['gcp', gcpCredential],
    ['github', githubCredential],
    ['cloudflare', cloudflareCredential],
    ['anthropic', anthropicCredential],
    ['openai', openaiCredential],
    ['devin', devinCredential],
  ] as const)('%s: 許可リスト外のキーを返さない', (_type, credential) => {
    const keys = Object.keys(extractPublicIntegrationConfig(credential))
    for (const key of keys) {
      expect(PUBLIC_INTEGRATION_CONFIG_KEYS).toContain(key)
    }
  })
})
