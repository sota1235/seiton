import { describe, expect, it } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import { normalizeCredentialInput } from './credential-normalization'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pkcs8Pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
const pkcs1Pem = privateKey.export({ type: 'pkcs1', format: 'pem' }) as string

function gcpCredential(privateKeyValue: string = pkcs8Pem) {
  return {
    type: 'gcp' as const,
    serviceAccountKeyJson: JSON.stringify({
      type: 'service_account',
      project_id: 'admin-seiton',
      private_key_id: 'key-id',
      private_key: privateKeyValue,
      client_email: 'seiton-scan@admin-seiton.iam.gserviceaccount.com',
    }),
    organizationId: null,
    projectId: 'admin-seiton',
  }
}

function githubCredential(privateKeyValue: string = pkcs1Pem) {
  return {
    type: 'github' as const,
    appId: '12345',
    privateKey: privateKeyValue,
    installationId: 678,
    method: 'private_key' as const,
  }
}

function cloudflareCredential(overrides: { apiToken?: string; accountId?: string } = {}) {
  return {
    type: 'cloudflare' as const,
    apiToken: overrides.apiToken ?? 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_Ab',
    accountId: overrides.accountId ?? '0123456789abcdef0123456789abcdef',
  }
}

describe('normalizeCredentialInput (gcp)', () => {
  it('正常なキーを受理し、メタ情報を返す', () => {
    const result = normalizeCredentialInput(gcpCredential())

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.gcp).toEqual({
      clientEmail: 'seiton-scan@admin-seiton.iam.gserviceaccount.com',
      privateKeyId: 'key-id',
    })
  })

  it('literal な \\n で壊れたキーは修復して返す', () => {
    const mangled = gcpCredential(pkcs8Pem.replace(/\n/g, '\\n'))
    const result = normalizeCredentialInput(mangled)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    if (result.credential.type !== 'gcp') throw new Error('unexpected type')
    const parsed = JSON.parse(result.credential.serviceAccountKeyJson) as Record<string, string>
    expect(parsed['private_key']).toBe(pkcs8Pem)
  })

  it('パースできないキーは原因別メッセージでエラーにする', () => {
    const result = normalizeCredentialInput(gcpCredential('broken'))

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('private_key')
  })
})

describe('normalizeCredentialInput (github)', () => {
  it('正常な鍵は PKCS#8 に正規化して返す', () => {
    const result = normalizeCredentialInput(githubCredential())

    expect(result.ok).toBe(true)
    if (!result.ok) return
    if (result.credential.type !== 'github') throw new Error('unexpected type')
    expect(result.credential.privateKey).toContain('-----BEGIN PRIVATE KEY-----')
    expect(result.gcp).toBeUndefined()
  })

  it('途中で切れた鍵は原因別メッセージでエラーにする', () => {
    const truncated = `${pkcs1Pem.slice(0, 300)}`
    const result = normalizeCredentialInput(githubCredential(truncated))

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('切れている可能性')
  })
})

describe('normalizeCredentialInput (cloudflare)', () => {
  it('前後の空白を落とし、Account ID を小文字に揃えて返す', () => {
    const result = normalizeCredentialInput(
      cloudflareCredential({
        apiToken: ' AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_Ab\n',
        accountId: '0123456789ABCDEF0123456789ABCDEF',
      }),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    if (result.credential.type !== 'cloudflare') throw new Error('unexpected type')
    expect(result.credential.apiToken).toBe('AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_Ab')
    expect(result.credential.accountId).toBe('0123456789abcdef0123456789abcdef')
    expect(result.gcp).toBeUndefined()
  })

  it('形式が不正なトークンは原因別メッセージでエラーにする', () => {
    const result = normalizeCredentialInput(cloudflareCredential({ apiToken: 'broken token' }))

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('API トークンの形式')
  })

  it('形式が不正な Account ID はエラーにする', () => {
    const result = normalizeCredentialInput(cloudflareCredential({ accountId: 'not-an-account-id' }))

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('Account ID')
  })
})

describe('normalizeCredentialInput (onepassword)', () => {
  const validToken = `ops_${'A'.repeat(40)}`

  it('前後の空白を落としたトークンで credential を置き換える', () => {
    const result = normalizeCredentialInput({
      type: 'onepassword',
      serviceAccountToken: `  ${validToken}\n`,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    if (result.credential.type !== 'onepassword') throw new Error('unexpected type')
    expect(result.credential.serviceAccountToken).toBe(validToken)
    expect(result.gcp).toBeUndefined()
  })

  it('形式が不正なトークンは原因別メッセージでエラーにする', () => {
    const result = normalizeCredentialInput({
      type: 'onepassword',
      serviceAccountToken: 'not-a-token',
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('Service Account トークンの形式')
  })
})
