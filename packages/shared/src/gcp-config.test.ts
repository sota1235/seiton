import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { getGCPConfig, isGCPIntegrationConfigured, extractServiceAccountKeyId } from './gcp-config'

const GCP_ENV_KEYS = [
  'GCP_SERVICE_ACCOUNT_KEY_JSON',
  'GCP_ORGANIZATION_ID',
  'GCP_PROJECT_ID',
] as const

const VALID_SA_KEY_JSON = JSON.stringify({
  type: 'service_account',
  client_email: 'test@project.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nfake\n-----END PRIVATE KEY-----\n',
})

describe('getGCPConfig', () => {
  const originalEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    for (const key of GCP_ENV_KEYS) {
      originalEnv[key] = process.env[key]
      delete process.env[key]
    }
  })

  afterEach(() => {
    for (const key of GCP_ENV_KEYS) {
      if (originalEnv[key] === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = originalEnv[key]
      }
    }
  })

  it('GCP_SERVICE_ACCOUNT_KEY_JSON が未設定の場合は null を返す', () => {
    process.env['GCP_ORGANIZATION_ID'] = '123456789'

    expect(getGCPConfig()).toBeNull()
  })

  it('GCP_ORGANIZATION_ID も GCP_PROJECT_ID も未設定の場合は null を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = VALID_SA_KEY_JSON

    expect(getGCPConfig()).toBeNull()
  })

  it('GCP_ORGANIZATION_ID が設定されている場合に設定を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = VALID_SA_KEY_JSON
    process.env['GCP_ORGANIZATION_ID'] = '123456789'

    const config = getGCPConfig()

    expect(config).toEqual({
      organizationId: '123456789',
      projectId: null,
      serviceAccountKeyJson: VALID_SA_KEY_JSON,
    })
  })

  it('GCP_PROJECT_ID が設定されている場合に設定を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = VALID_SA_KEY_JSON
    process.env['GCP_PROJECT_ID'] = 'my-project'

    const config = getGCPConfig()

    expect(config).toEqual({
      organizationId: null,
      projectId: 'my-project',
      serviceAccountKeyJson: VALID_SA_KEY_JSON,
    })
  })

  it('GCP_ORGANIZATION_ID と GCP_PROJECT_ID の両方が設定されている場合は両方を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = VALID_SA_KEY_JSON
    process.env['GCP_ORGANIZATION_ID'] = '123456789'
    process.env['GCP_PROJECT_ID'] = 'my-project'

    const config = getGCPConfig()

    expect(config).toEqual({
      organizationId: '123456789',
      projectId: 'my-project',
      serviceAccountKeyJson: VALID_SA_KEY_JSON,
    })
  })

  it('GCP_SERVICE_ACCOUNT_KEY_JSON が不正な JSON の場合は null を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = 'not-valid-json'
    process.env['GCP_PROJECT_ID'] = 'my-project'

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(getGCPConfig()).toBeNull()
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('not valid JSON'))
    warnSpy.mockRestore()
  })

  it('GCP_SERVICE_ACCOUNT_KEY_JSON に client_email が含まれない場合は null を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = JSON.stringify({ private_key: 'key' })
    process.env['GCP_PROJECT_ID'] = 'my-project'

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(getGCPConfig()).toBeNull()
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })

  it('GCP_SERVICE_ACCOUNT_KEY_JSON に private_key が含まれない場合は null を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = JSON.stringify({ client_email: 'a@b.com' })
    process.env['GCP_PROJECT_ID'] = 'my-project'

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(getGCPConfig()).toBeNull()
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })

  it('GCP_ORGANIZATION_ID が数値でない場合は null を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = VALID_SA_KEY_JSON
    process.env['GCP_ORGANIZATION_ID'] = 'not-numeric'

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(getGCPConfig()).toBeNull()
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('invalid format'))
    warnSpy.mockRestore()
  })

  it('GCP_PROJECT_ID のフォーマットが不正な場合は null を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = VALID_SA_KEY_JSON
    process.env['GCP_PROJECT_ID'] = 'INVALID_PROJECT'

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(getGCPConfig()).toBeNull()
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('invalid format'))
    warnSpy.mockRestore()
  })
})

describe('isGCPIntegrationConfigured', () => {
  const originalEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    for (const key of GCP_ENV_KEYS) {
      originalEnv[key] = process.env[key]
      delete process.env[key]
    }
  })

  afterEach(() => {
    for (const key of GCP_ENV_KEYS) {
      if (originalEnv[key] === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = originalEnv[key]
      }
    }
  })

  it('設定が揃っている場合は true を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = VALID_SA_KEY_JSON
    process.env['GCP_PROJECT_ID'] = 'my-project'

    expect(isGCPIntegrationConfigured()).toBe(true)
  })

  it('設定が不足している場合は false を返す', () => {
    expect(isGCPIntegrationConfigured()).toBe(false)
  })
})

describe('extractServiceAccountKeyId', () => {
  it('SA キー JSON から private_key_id 全文を取り出す', () => {
    const json = JSON.stringify({
      type: 'service_account',
      private_key_id: 'abcdef0123456789abcdef0123456789abcdef01',
      client_email: 'sa@project.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n',
    })
    expect(extractServiceAccountKeyId(json)).toBe('abcdef0123456789abcdef0123456789abcdef01')
  })

  it('private_key_id がない場合は null', () => {
    expect(extractServiceAccountKeyId(JSON.stringify({ client_email: 'a@b' }))).toBeNull()
    expect(extractServiceAccountKeyId(JSON.stringify({ private_key_id: '' }))).toBeNull()
  })

  it('JSON でない入力は null', () => {
    expect(extractServiceAccountKeyId('not json')).toBeNull()
  })
})
