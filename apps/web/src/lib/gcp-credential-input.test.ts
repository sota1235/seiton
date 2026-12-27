import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findTenantServiceAccount: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  findTenantServiceAccount: mocks.findTenantServiceAccount,
}))

import {
  resolveAndNormalizeCredentialInput,
  resolveTenantServiceAccountEmail,
} from './gcp-credential-input'
import type { CredentialInput } from './credential-normalization'

const AGENTS_PROJECT = 'seiton-agents-staging'
const TENANT_EMAIL = `tenant-abc@${AGENTS_PROJECT}.iam.gserviceaccount.com`

const keylessInput = {
  type: 'gcp',
  authMethod: 'impersonation',
  scope: 'project',
  projectId: 'customer-project',
} as CredentialInput

const keyInput = {
  type: 'gcp',
  authMethod: 'service_account_key',
  scope: 'project',
  projectId: 'customer-project',
  serviceAccountKeyJson: '{}',
} as CredentialInput

const anthropicKeylessInput = {
  type: 'anthropic',
  authMethod: 'workload_identity',
  anthropicOrganizationId: '12345678-90ab-cdef-1234-567890abcdef',
  federationRuleId: 'fdrl_01AbCdEfGhIjKlMnOpQrStUv',
} as CredentialInput

const githubInput = {
  type: 'github',
  appId: '1',
  privateKey: 'x',
  installationId: 1,
  method: 'private_key',
} as CredentialInput

beforeEach(() => {
  vi.clearAllMocks()
  process.env['GCP_AGENTS_PROJECT_ID'] = AGENTS_PROJECT
})

afterEach(() => {
  delete process.env['GCP_AGENTS_PROJECT_ID']
  delete process.env['ANTHROPIC_KEYLESS_ENABLED']
})

describe('resolveTenantServiceAccountEmail', () => {
  it('キーレス方式では組織に払い出した SA を返す', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue({ email: TENANT_EMAIL, status: 'active' })

    const result = await resolveTenantServiceAccountEmail(keylessInput, 'org-1')

    expect(result).toEqual({ ok: true, email: TENANT_EMAIL })
    // 引数はセッションの組織 ID のみ。入力から SA を受け取らないことが対策の要
    expect(mocks.findTenantServiceAccount).toHaveBeenCalledWith('org-1')
  })

  it('無効化済み（disabled）の SA には 400 で拒否する（無効な SA に紐付けて保存させない）', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue({ email: TENANT_EMAIL, status: 'disabled' })

    const result = await resolveTenantServiceAccountEmail(keylessInput, 'org-1')

    expect(result).toMatchObject({ ok: false, status: 400 })
    expect((result as { error: string }).error).toContain('無効化')
  })

  it('キー方式では SA を引かない', async () => {
    const result = await resolveTenantServiceAccountEmail(keyInput, 'org-1')

    expect(result).toEqual({ ok: true, email: null })
    expect(mocks.findTenantServiceAccount).not.toHaveBeenCalled()
  })

  it('GCP 以外の種別では SA を引かない', async () => {
    const result = await resolveTenantServiceAccountEmail(githubInput, 'org-1')

    expect(result).toEqual({ ok: true, email: null })
    expect(mocks.findTenantServiceAccount).not.toHaveBeenCalled()
  })

  it('SA が未発行なら 400 で拒否する', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(null)

    const result = await resolveTenantServiceAccountEmail(keylessInput, 'org-1')

    expect(result).toMatchObject({ ok: false, status: 400 })
  })

  it('キーレス連携が無効な環境では 503 で拒否する', async () => {
    delete process.env['GCP_AGENTS_PROJECT_ID']

    const result = await resolveTenantServiceAccountEmail(keylessInput, 'org-1')

    expect(result).toMatchObject({ ok: false, status: 503 })
    expect(mocks.findTenantServiceAccount).not.toHaveBeenCalled()
  })

  it('Anthropic のキーレスは、有効にした環境でだけ受け付ける', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue({ email: TENANT_EMAIL, status: 'active' })

    expect(await resolveTenantServiceAccountEmail(anthropicKeylessInput, 'org-1')).toMatchObject({ ok: false, status: 503 })
    expect(mocks.findTenantServiceAccount).not.toHaveBeenCalled()

    process.env['ANTHROPIC_KEYLESS_ENABLED'] = 'true'
    expect(await resolveTenantServiceAccountEmail(anthropicKeylessInput, 'org-1')).toEqual({ ok: true, email: TENANT_EMAIL })

    // テナント SA を発行できない環境では、フラグだけでは有効にならない
    delete process.env['GCP_AGENTS_PROJECT_ID']
    expect(await resolveTenantServiceAccountEmail(anthropicKeylessInput, 'org-1')).toMatchObject({ ok: false, status: 503 })
  })

  it('Anthropic の Admin API Key 方式では SA を引かない', async () => {
    const input: CredentialInput = { type: 'anthropic', adminApiKey: 'x' }
    expect(await resolveTenantServiceAccountEmail(input, 'org-1')).toEqual({ ok: true, email: null })
    expect(mocks.findTenantServiceAccount).not.toHaveBeenCalled()
  })
})

describe('resolveAndNormalizeCredentialInput', () => {
  it('キーレス方式は解決した SA メールを埋め込んだ保存形を返す', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue({ email: TENANT_EMAIL, status: 'active' })

    const result = await resolveAndNormalizeCredentialInput(keylessInput, 'org-1')

    expect(result).toMatchObject({
      ok: true,
      credential: {
        type: 'gcp',
        authMethod: 'impersonation',
        serviceAccountEmail: TENANT_EMAIL,
        projectId: 'customer-project',
      },
    })
  })

  it('SA の解決に失敗した場合はそのステータスのまま返す', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(null)

    const result = await resolveAndNormalizeCredentialInput(keylessInput, 'org-1')

    expect(result).toMatchObject({ ok: false, status: 400 })
  })

  it('正規化エラーは 400 で返す', async () => {
    const result = await resolveAndNormalizeCredentialInput(keyInput, 'org-1')

    expect(result).toMatchObject({ ok: false, status: 400 })
  })
})
