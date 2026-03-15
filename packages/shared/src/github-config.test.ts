import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { getGitHubConfig, isGitHubIntegrationConfigured } from './github-config'

const GITHUB_ENV_KEYS = [
  'GITHUB_APP_ID',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_APP_INSTALLATION_ID',
  'GITHUB_INTEGRATION_METHOD',
] as const

describe('getGitHubConfig', () => {
  const originalEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    for (const key of GITHUB_ENV_KEYS) {
      originalEnv[key] = process.env[key]
      delete process.env[key]
    }
  })

  afterEach(() => {
    for (const key of GITHUB_ENV_KEYS) {
      if (originalEnv[key] === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = originalEnv[key]
      }
    }
  })

  it('すべての環境変数が設定されている場合に設定を返す', () => {
    process.env['GITHUB_APP_ID'] = '12345'
    process.env['GITHUB_APP_PRIVATE_KEY'] = 'test-key'
    process.env['GITHUB_APP_INSTALLATION_ID'] = '67890'
    process.env['GITHUB_INTEGRATION_METHOD'] = 'private_key'

    const config = getGitHubConfig()

    expect(config).toEqual({
      method: 'private_key',
      appId: '12345',
      privateKey: 'test-key',
      installationId: 67890,
    })
  })

  it('GITHUB_INTEGRATION_METHOD が未設定の場合はデフォルトで private_key を使用する', () => {
    process.env['GITHUB_APP_ID'] = '12345'
    process.env['GITHUB_APP_PRIVATE_KEY'] = 'test-key'
    process.env['GITHUB_APP_INSTALLATION_ID'] = '67890'

    const config = getGitHubConfig()

    expect(config?.method).toBe('private_key')
  })

  it('GITHUB_APP_ID が未設定の場合は null を返す', () => {
    process.env['GITHUB_APP_PRIVATE_KEY'] = 'test-key'
    process.env['GITHUB_APP_INSTALLATION_ID'] = '67890'

    expect(getGitHubConfig()).toBeNull()
  })

  it('GITHUB_APP_PRIVATE_KEY が未設定の場合は null を返す', () => {
    process.env['GITHUB_APP_ID'] = '12345'
    process.env['GITHUB_APP_INSTALLATION_ID'] = '67890'

    expect(getGitHubConfig()).toBeNull()
  })

  it('GITHUB_APP_INSTALLATION_ID が未設定の場合は null を返す', () => {
    process.env['GITHUB_APP_ID'] = '12345'
    process.env['GITHUB_APP_PRIVATE_KEY'] = 'test-key'

    expect(getGitHubConfig()).toBeNull()
  })

  it('GITHUB_APP_INSTALLATION_ID が数値でない場合は null を返す', () => {
    process.env['GITHUB_APP_ID'] = '12345'
    process.env['GITHUB_APP_PRIVATE_KEY'] = 'test-key'
    process.env['GITHUB_APP_INSTALLATION_ID'] = 'not-a-number'

    expect(getGitHubConfig()).toBeNull()
  })
})

describe('isGitHubIntegrationConfigured', () => {
  const originalEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    for (const key of GITHUB_ENV_KEYS) {
      originalEnv[key] = process.env[key]
      delete process.env[key]
    }
  })

  afterEach(() => {
    for (const key of GITHUB_ENV_KEYS) {
      if (originalEnv[key] === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = originalEnv[key]
      }
    }
  })

  it('設定が揃っている場合は true を返す', () => {
    process.env['GITHUB_APP_ID'] = '12345'
    process.env['GITHUB_APP_PRIVATE_KEY'] = 'test-key'
    process.env['GITHUB_APP_INSTALLATION_ID'] = '67890'

    expect(isGitHubIntegrationConfigured()).toBe(true)
  })

  it('設定が不足している場合は false を返す', () => {
    expect(isGitHubIntegrationConfigured()).toBe(false)
  })
})
