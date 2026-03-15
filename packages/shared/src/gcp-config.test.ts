import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { getGCPConfig, isGCPIntegrationConfigured } from './gcp-config'

const GCP_ENV_KEYS = [
  'GCP_SERVICE_ACCOUNT_KEY_JSON',
  'GCP_ORGANIZATION_ID',
  'GCP_PROJECT_ID',
] as const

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
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = '{"type":"service_account"}'

    expect(getGCPConfig()).toBeNull()
  })

  it('GCP_ORGANIZATION_ID が設定されている場合に設定を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = '{"type":"service_account"}'
    process.env['GCP_ORGANIZATION_ID'] = '123456789'

    const config = getGCPConfig()

    expect(config).toEqual({
      organizationId: '123456789',
      projectId: null,
      serviceAccountKeyJson: '{"type":"service_account"}',
    })
  })

  it('GCP_PROJECT_ID が設定されている場合に設定を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = '{"type":"service_account"}'
    process.env['GCP_PROJECT_ID'] = 'my-project'

    const config = getGCPConfig()

    expect(config).toEqual({
      organizationId: null,
      projectId: 'my-project',
      serviceAccountKeyJson: '{"type":"service_account"}',
    })
  })

  it('GCP_ORGANIZATION_ID と GCP_PROJECT_ID の両方が設定されている場合は両方を返す', () => {
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = '{"type":"service_account"}'
    process.env['GCP_ORGANIZATION_ID'] = '123456789'
    process.env['GCP_PROJECT_ID'] = 'my-project'

    const config = getGCPConfig()

    expect(config).toEqual({
      organizationId: '123456789',
      projectId: 'my-project',
      serviceAccountKeyJson: '{"type":"service_account"}',
    })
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
    process.env['GCP_SERVICE_ACCOUNT_KEY_JSON'] = '{"type":"service_account"}'
    process.env['GCP_PROJECT_ID'] = 'my-project'

    expect(isGCPIntegrationConfigured()).toBe(true)
  })

  it('設定が不足している場合は false を返す', () => {
    expect(isGCPIntegrationConfigured()).toBe(false)
  })
})
