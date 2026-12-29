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
    authMethod: 'service_account_key' as const,
    scope: 'project' as const,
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
    if (result.credential.authMethod !== 'service_account_key') throw new Error('unexpected method')
    const parsed = JSON.parse(result.credential.serviceAccountKeyJson) as Record<string, string>
    expect(parsed['private_key']).toBe(pkcs8Pem)
  })

  it('パースできないキーは原因別メッセージでエラーにする', () => {
    const result = normalizeCredentialInput(gcpCredential('broken'))

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('private_key')
  })

  it('scope=project は projectId のみを持つ payload に変換する', () => {
    const result = normalizeCredentialInput(gcpCredential())

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.credential).toMatchObject({
      type: 'gcp',
      authMethod: 'service_account_key',
      organizationId: null,
      projectId: 'admin-seiton',
    })
  })

  it('scope=organization は organizationId のみを持つ payload に変換する', () => {
    const { type, serviceAccountKeyJson, authMethod } = gcpCredential()
    const result = normalizeCredentialInput({
      type,
      serviceAccountKeyJson,
      authMethod,
      scope: 'organization' as const,
      organizationId: '123456789012',
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.credential).toMatchObject({
      organizationId: '123456789012',
      projectId: null,
    })
  })
})

describe('normalizeCredentialInput (gcp / キーレス)', () => {
  const keylessInput = {
    type: 'gcp' as const,
    authMethod: 'impersonation' as const,
    scope: 'project' as const,
    projectId: 'customer-project',
  }

  it('呼び出し元が解決したテナント SA を payload に入れる', () => {
    const result = normalizeCredentialInput(keylessInput, {
      tenantServiceAccountEmail: 'tenant-abc@seiton-agents-staging.iam.gserviceaccount.com',
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.credential).toEqual({
      type: 'gcp',
      authMethod: 'impersonation',
      serviceAccountEmail: 'tenant-abc@seiton-agents-staging.iam.gserviceaccount.com',
      organizationId: null,
      projectId: 'customer-project',
    })
    // キーレス方式ではキー由来のメタ情報を持たない
    expect(result.gcp).toBeUndefined()
  })

  it('テナント SA が渡されていない場合はエラーにする（入力からは受け取らない）', () => {
    const result = normalizeCredentialInput(keylessInput)

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('テナント用サービスアカウント')
  })
})

describe('GitHub の App ID', () => {
  const normalize = (type: 'github' | 'github_issues', appId: string) => {
    const base = { appId, privateKey: pkcs1Pem, installationId: 678 }
    return normalizeCredentialInput(type === 'github' ? { type, ...base, method: 'private_key' } : { type, ...base })
  }

  it.each(['github', 'github_issues'] as const)('%s: 前後の空白を落として受け付ける', (type) => {
    expect(normalize(type, ' 123456 ')).toMatchObject({ ok: true, credential: { type, appId: '123456' } })
  })

  it.each([
    ['github', 'Iv1.0123456789abcdef'],
    ['github', 'pasted-secret-value'],
    ['github', '12a'],
    ['github', '1'.repeat(21)],
    ['github_issues', 'Iv1.0123456789abcdef'],
  ] as const)('%s: 数字ではない・長すぎる %j は断り、入力された値はメッセージに載せない', (type, appId) => {
    const result = normalize(type, appId)

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('App ID') })
    expect(JSON.stringify(result)).not.toContain(appId)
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

describe('normalizeCredentialInput (anthropic)', () => {
  const validKey = `sk-ant-admin01-${'A'.repeat(60)}`

  it('前後の空白を落とした Admin API Key で credential を置き換える', () => {
    const result = normalizeCredentialInput({ type: 'anthropic', adminApiKey: ` ${validKey}\n` })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.credential).toEqual({ type: 'anthropic', authMethod: 'admin_api_key', adminApiKey: validKey })
    expect(result.gcp).toBeUndefined()
  })

  it('通常の API キーは原因別メッセージでエラーにする', () => {
    const result = normalizeCredentialInput({ type: 'anthropic', adminApiKey: `sk-ant-api03-${'A'.repeat(60)}` })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('通常の API キー')
  })

  it('形式が不正なキーはエラーにする', () => {
    const result = normalizeCredentialInput({ type: 'anthropic', adminApiKey: 'broken key' })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('Admin API Key の形式')
  })
})

describe('normalizeCredentialInput (anthropic / キーレス)', () => {
  const input = {
    type: 'anthropic' as const,
    authMethod: 'workload_identity' as const,
    anthropicOrganizationId: ' 12345678-90ab-cdef-1234-567890abcdef ',
    federationRuleId: ' fdrl_01AbCdEfGhIjKlMnOpQrStUv ',
  }
  const options = { tenantServiceAccountEmail: 'tenant-abc@seiton-agents.iam.gserviceaccount.com' }

  it('呼び出し元が解決したテナント SA を payload に入れる', () => {
    expect(normalizeCredentialInput(input, options)).toEqual({
      ok: true,
      credential: {
        type: 'anthropic',
        authMethod: 'workload_identity',
        serviceAccountEmail: options.tenantServiceAccountEmail,
        anthropicOrganizationId: '12345678-90ab-cdef-1234-567890abcdef',
        federationRuleId: 'fdrl_01AbCdEfGhIjKlMnOpQrStUv',
      },
    })
  })

  it('テナント SA が渡されていない場合はエラーにする（入力からは受け取らない）', () => {
    const withEmail = { ...input, serviceAccountEmail: 'attacker@evil.iam.gserviceaccount.com' }
    expect(normalizeCredentialInput(withEmail)).toMatchObject({ ok: false })
  })

  it.each([
    ['anthropicOrganizationId', 'Organization ID の形式'],
    ['federationRuleId', 'ルール ID の形式'],
  ] as const)('%s にキーの値を貼り付けたら、値を出さずにエラーにする', (field, message) => {
    const secret = `sk-ant-admin01-${'A'.repeat(60)}`
    const result = normalizeCredentialInput({ ...input, [field]: secret }, options)

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain(message)
    expect(result.error).not.toContain(secret)
  })
})

describe('normalizeCredentialInput (openai)', () => {
  const validKey = `sk-admin-${'A'.repeat(60)}`

  it('前後の空白を落とした Admin API Key で credential を置き換える', () => {
    expect(normalizeCredentialInput({ type: 'openai', adminApiKey: ` ${validKey}\n` })).toEqual({
      ok: true,
      credential: { type: 'openai', adminApiKey: validKey },
    })
  })

  it.each([
    [`sk-proj-${'A'.repeat(60)}`, '通常の API キー'],
    ['broken key', 'Admin API Key の形式'],
  ])('%s は原因別メッセージでエラーにする', (adminApiKey, message) => {
    const result = normalizeCredentialInput({ type: 'openai', adminApiKey })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain(message)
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

describe('normalizeCredentialInput (devin)', () => {
  const apiKey = `cog_${'A'.repeat(40)}`

  it('組織を指定した入力は、正規化したキーと Organization ID を返す', () => {
    expect(
      normalizeCredentialInput({ type: 'devin', apiKey: ` ${apiKey}\n`, scope: 'organization', organizationId: ' org-abc123 ' }),
    ).toEqual({ ok: true, credential: { type: 'devin', apiKey, organizationId: 'org-abc123' } })
  })

  it('Enterprise 全体の入力は organizationId を null にする', () => {
    expect(normalizeCredentialInput({ type: 'devin', apiKey, scope: 'enterprise' })).toEqual({
      ok: true,
      credential: { type: 'devin', apiKey, organizationId: null },
    })
  })

  it('旧形式のキーと不正な Organization ID は、原因別のメッセージで弾く', () => {
    const legacy = normalizeCredentialInput({ type: 'devin', apiKey: `apk_${'A'.repeat(40)}`, scope: 'enterprise' })
    expect(legacy).toMatchObject({ ok: false, error: expect.stringContaining('旧形式の API キー') })

    const badOrg = normalizeCredentialInput({ type: 'devin', apiKey, scope: 'organization', organizationId: 'my-org' })
    expect(badOrg).toMatchObject({ ok: false, error: expect.stringContaining('Organization ID') })
  })
})
