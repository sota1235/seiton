import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findTenantServiceAccount: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  findTenantServiceAccount: mocks.findTenantServiceAccount,
}))

import { resolveGCPTenantServiceAccountEmail } from './gcp-credential-input'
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
})

describe('resolveGCPTenantServiceAccountEmail', () => {
  it('キーレス方式では組織に払い出した SA を返す', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue({ email: TENANT_EMAIL })

    const result = await resolveGCPTenantServiceAccountEmail(keylessInput, 'org-1')

    expect(result).toEqual({ ok: true, email: TENANT_EMAIL })
    // 引数はセッションの組織 ID のみ。入力から SA を受け取らないことが対策の要
    expect(mocks.findTenantServiceAccount).toHaveBeenCalledWith('org-1')
  })

  it('キー方式では SA を引かない', async () => {
    const result = await resolveGCPTenantServiceAccountEmail(keyInput, 'org-1')

    expect(result).toEqual({ ok: true, email: null })
    expect(mocks.findTenantServiceAccount).not.toHaveBeenCalled()
  })

  it('GCP 以外の種別では SA を引かない', async () => {
    const result = await resolveGCPTenantServiceAccountEmail(githubInput, 'org-1')

    expect(result).toEqual({ ok: true, email: null })
    expect(mocks.findTenantServiceAccount).not.toHaveBeenCalled()
  })

  it('SA が未発行なら 400 で拒否する', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(null)

    const result = await resolveGCPTenantServiceAccountEmail(keylessInput, 'org-1')

    expect(result).toMatchObject({ ok: false, status: 400 })
  })

  it('キーレス連携が無効な環境では 503 で拒否する', async () => {
    delete process.env['GCP_AGENTS_PROJECT_ID']

    const result = await resolveGCPTenantServiceAccountEmail(keylessInput, 'org-1')

    expect(result).toMatchObject({ ok: false, status: 503 })
    expect(mocks.findTenantServiceAccount).not.toHaveBeenCalled()
  })
})
