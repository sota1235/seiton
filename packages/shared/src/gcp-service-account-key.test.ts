import { describe, expect, it } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import {
  SERVICE_ACCOUNT_KEY_JSON_MAX_LENGTH,
  normalizeServiceAccountKeyJson,
  SERVICE_ACCOUNT_KEY_ERROR_MESSAGES,
} from './gcp-service-account-key'

const { privateKey: rsaPem } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

const { privateKey: ecPem } = generateKeyPairSync('ec', {
  namedCurve: 'P-256',
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

function buildKeyJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: 'service_account',
    project_id: 'admin-seiton',
    private_key_id: 'd944ec56e7468d3300a492792b55e48a',
    private_key: rsaPem,
    client_email: 'seiton-scan@admin-seiton.iam.gserviceaccount.com',
    ...overrides,
  })
}

describe('normalizeServiceAccountKeyJson', () => {
  it('正常な JSON を受け付け、client_email と private_key_id を返す', () => {
    const result = normalizeServiceAccountKeyJson(buildKeyJson())

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.clientEmail).toBe('seiton-scan@admin-seiton.iam.gserviceaccount.com')
    expect(result.privateKeyId).toBe('d944ec56e7468d3300a492792b55e48a')
  })

  it('private_key_id がない場合は null を返す', () => {
    const result = normalizeServiceAccountKeyJson(buildKeyJson({ private_key_id: undefined }))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.privateKeyId).toBeNull()
  })

  it.each(['external_account', 'authorized_user', 'impersonated_service_account', undefined])(
    'type が %s の JSON は not_service_account',
    (type) => {
      const result = normalizeServiceAccountKeyJson(buildKeyJson({ type }))

      expect(result).toEqual({ ok: false, error: 'not_service_account' })
    },
  )

  it('googleapis.com 以外の universe_domain は unsupported_universe', () => {
    const result = normalizeServiceAccountKeyJson(buildKeyJson({ universe_domain: 'other.example' }))

    expect(result).toEqual({ ok: false, error: 'unsupported_universe' })
  })

  it('サービスアカウントキーに不要な項目は json と credentials の両方から取り除く', () => {
    const result = normalizeServiceAccountKeyJson(
      buildKeyJson({
        client_id: '123456789',
        token_url: 'https://attacker.example/token',
        credential_source: { file: '/proc/self/environ' },
        service_account_impersonation_url: 'https://attacker.example/impersonate',
        universe_domain: 'googleapis.com',
      }),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    const expected = {
      type: 'service_account',
      project_id: 'admin-seiton',
      private_key_id: 'd944ec56e7468d3300a492792b55e48a',
      client_id: '123456789',
      client_email: 'seiton-scan@admin-seiton.iam.gserviceaccount.com',
      private_key: rsaPem,
    }
    expect(result.credentials).toEqual(expected)
    expect(JSON.parse(result.json)).toEqual(expected)
  })

  it('client_email 等の必要なフィールドを保持したまま正規化する', () => {
    const result = normalizeServiceAccountKeyJson(buildKeyJson())

    expect(result.ok).toBe(true)
    if (!result.ok) return
    const parsed = JSON.parse(result.json) as Record<string, unknown>
    expect(parsed['type']).toBe('service_account')
    expect(parsed['project_id']).toBe('admin-seiton')
    expect(parsed['private_key']).toContain('-----BEGIN PRIVATE KEY-----')
  })

  it('literal な \\n でエスケープされた private_key を修復する', () => {
    const escaped = rsaPem.replace(/\n/g, '\\n')
    const result = normalizeServiceAccountKeyJson(buildKeyJson({ private_key: escaped }))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    const parsed = JSON.parse(result.json) as Record<string, string>
    expect(parsed['private_key']).toBe(rsaPem)
  })

  it('改行が失われた private_key を修復する', () => {
    const flattened = rsaPem.replace(/\n/g, '')
    const result = normalizeServiceAccountKeyJson(buildKeyJson({ private_key: flattened }))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    const parsed = JSON.parse(result.json) as Record<string, string>
    expect(parsed['private_key']).toBe(rsaPem)
  })

  it('JSON としてパースできない場合は invalid_json', () => {
    const result = normalizeServiceAccountKeyJson('{ not json')

    expect(result).toEqual({ ok: false, error: 'invalid_json' })
  })

  it('JSON 配列は invalid_json', () => {
    const result = normalizeServiceAccountKeyJson('[]')

    expect(result).toEqual({ ok: false, error: 'invalid_json' })
  })

  it('client_email がない場合は missing_client_email', () => {
    const result = normalizeServiceAccountKeyJson(buildKeyJson({ client_email: undefined }))

    expect(result).toEqual({ ok: false, error: 'missing_client_email' })
  })

  it('private_key がない場合は missing_private_key', () => {
    const result = normalizeServiceAccountKeyJson(buildKeyJson({ private_key: undefined }))

    expect(result).toEqual({ ok: false, error: 'missing_private_key' })
  })

  it('BEGIN マーカーがない private_key は private_key_missing_begin_marker', () => {
    const result = normalizeServiceAccountKeyJson(buildKeyJson({ private_key: 'not a pem' }))

    expect(result).toEqual({ ok: false, error: 'private_key_missing_begin_marker' })
  })

  it('END マーカーがない private_key は private_key_missing_end_marker', () => {
    const truncated = rsaPem.slice(0, rsaPem.length - 40)
    const result = normalizeServiceAccountKeyJson(buildKeyJson({ private_key: truncated }))

    expect(result).toEqual({ ok: false, error: 'private_key_missing_end_marker' })
  })

  it('本文が壊れた private_key は private_key_unparsable', () => {
    const broken = rsaPem.replace(/\n[A-Za-z0-9+/]{20}/, '\nAAAAAAAAAAAAAAAAAAAA')
    const result = normalizeServiceAccountKeyJson(buildKeyJson({ private_key: broken }))

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe('private_key_unparsable')
  })

  it('RSA 以外の鍵は not_rsa_key', () => {
    const result = normalizeServiceAccountKeyJson(buildKeyJson({ private_key: ecPem }))

    expect(result).toEqual({ ok: false, error: 'not_rsa_key' })
  })

  it('上限を超える長さの JSON は too_long', () => {
    const long = JSON.stringify({ padding: 'a'.repeat(SERVICE_ACCOUNT_KEY_JSON_MAX_LENGTH) })
    const result = normalizeServiceAccountKeyJson(long)

    expect(result).toEqual({ ok: false, error: 'too_long' })
  })

  it('extractServiceAccountKeyId と同じ private_key_id を返す（重複排除キーのドリフト防止）', async () => {
    const { extractServiceAccountKeyId } = await import('./gcp-config')
    const json = buildKeyJson()
    const result = normalizeServiceAccountKeyJson(json)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.privateKeyId).toBe(extractServiceAccountKeyId(json))
    // 正規化後の JSON でも同じ値が取れること（managed-inventory は正規化後を読む）
    expect(extractServiceAccountKeyId(result.json)).toBe(result.privateKeyId)
  })

  it('全てのエラー種別にメッセージが定義されている', () => {
    for (const message of Object.values(SERVICE_ACCOUNT_KEY_ERROR_MESSAGES)) {
      expect(message.length).toBeGreaterThan(0)
    }
  })
})
