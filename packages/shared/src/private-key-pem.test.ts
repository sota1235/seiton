import { describe, expect, it } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import { PRIVATE_KEY_MAX_LENGTH, normalizePrivateKeyPem } from './private-key-pem'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pkcs8Pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
const pkcs1Pem = privateKey.export({ type: 'pkcs1', format: 'pem' }) as string

describe('normalizePrivateKeyPem', () => {
  it('正常な PKCS#8 PEM をそのまま受理する', () => {
    const result = normalizePrivateKeyPem(pkcs8Pem)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pem).toBe(pkcs8Pem)
    expect(result.keyObject.asymmetricKeyType).toBe('rsa')
  })

  it('PKCS#1 PEM を PKCS#8 に変換する', () => {
    const result = normalizePrivateKeyPem(pkcs1Pem)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pem).toContain('-----BEGIN PRIVATE KEY-----')
  })

  it('literal な \\n を実改行に修復する', () => {
    const result = normalizePrivateKeyPem(pkcs8Pem.replace(/\n/g, '\\n'))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pem).toBe(pkcs8Pem)
  })

  it('改行がスペースに化けた PEM を修復する', () => {
    const result = normalizePrivateKeyPem(pkcs8Pem.replace(/\n/g, ' '))

    expect(result.ok).toBe(true)
  })

  it('上限を超える入力は too_long', () => {
    const result = normalizePrivateKeyPem('a'.repeat(PRIVATE_KEY_MAX_LENGTH + 1))

    expect(result).toEqual({ ok: false, error: 'too_long' })
  })

  it('BEGIN マーカーがない入力は missing_begin_marker', () => {
    expect(normalizePrivateKeyPem('not a pem')).toEqual({ ok: false, error: 'missing_begin_marker' })
  })

  it('END マーカーがない入力は missing_end_marker', () => {
    const truncated = pkcs8Pem.slice(0, pkcs8Pem.length - 40)
    expect(normalizePrivateKeyPem(truncated)).toEqual({ ok: false, error: 'missing_end_marker' })
  })

  it('base64 として不正な本文は invalid_body', () => {
    const broken = '-----BEGIN PRIVATE KEY-----\n@@@invalid@@@\n-----END PRIVATE KEY-----'
    expect(normalizePrivateKeyPem(broken)).toEqual({ ok: false, error: 'invalid_body' })
  })

  it('鍵として解釈できない本文は unparsable', () => {
    const broken = '-----BEGIN PRIVATE KEY-----\nAAAAAAAA\n-----END PRIVATE KEY-----'
    expect(normalizePrivateKeyPem(broken)).toEqual({ ok: false, error: 'unparsable' })
  })
})
