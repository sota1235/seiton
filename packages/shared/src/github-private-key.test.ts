import { describe, it, expect } from 'vitest'
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto'
import {
  normalizeGitHubAppPrivateKey,
  githubPrivateKeyFingerprint,
  GITHUB_PRIVATE_KEY_MAX_LENGTH,
} from './github-private-key'

function generateRsaPems() {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return {
    // GitHub からダウンロードした .pem と同じ PKCS#1 形式
    pkcs1: privateKey.export({ type: 'pkcs1', format: 'pem' }) as string,
    pkcs8: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
  }
}

const { pkcs1, pkcs8 } = generateRsaPems()

describe('normalizeGitHubAppPrivateKey', () => {
  it('正常な PKCS#1 鍵を受け付け、PKCS#8 に変換して返す', () => {
    const result = normalizeGitHubAppPrivateKey(pkcs1)
    expect(result).not.toBeNull()
    expect(result).toContain('-----BEGIN PRIVATE KEY-----')
    expect(() => createPrivateKey(result as string)).not.toThrow()
  })

  it('正常な PKCS#8 鍵を受け付ける', () => {
    const result = normalizeGitHubAppPrivateKey(pkcs8)
    expect(result).not.toBeNull()
    expect(() => createPrivateKey(result as string)).not.toThrow()
  })

  it('前後に余分な空白・改行があっても受け付ける', () => {
    expect(normalizeGitHubAppPrivateKey(`\n\n  ${pkcs1}\n\n`)).not.toBeNull()
  })

  it('literal な \\n で 1 行になった鍵を修復する', () => {
    const escaped = pkcs1.replace(/\n/g, '\\n')
    expect(escaped).not.toContain('\n')
    expect(normalizeGitHubAppPrivateKey(escaped)).not.toBeNull()
  })

  it('改行がスペースに化けた鍵を修復する', () => {
    // staging で実際に発生した DECODER routines::unsupported の原因パターン
    const mangled = pkcs1.replace(/\n/g, ' ')
    expect(normalizeGitHubAppPrivateKey(mangled)).not.toBeNull()
  })

  it('改行が完全に失われた鍵を修復する', () => {
    const lines = pkcs1.trim().split('\n')
    const noNewlines = `${lines[0]}\n${lines.slice(1, -1).join('')}\n${lines[lines.length - 1]}`
    expect(normalizeGitHubAppPrivateKey(noNewlines)).not.toBeNull()
  })

  it('CRLF 改行の鍵を受け付ける', () => {
    expect(normalizeGitHubAppPrivateKey(pkcs1.replace(/\n/g, '\r\n'))).not.toBeNull()
  })

  it('途中で切れた鍵は拒否する', () => {
    const truncated = `${pkcs1.slice(0, 300)}\n-----END RSA PRIVATE KEY-----\n`
    expect(normalizeGitHubAppPrivateKey(truncated)).toBeNull()
  })

  it('PEM ヘッダのない文字列は拒否する', () => {
    expect(normalizeGitHubAppPrivateKey('not-a-key')).toBeNull()
  })

  it('END マーカーがない鍵は拒否する', () => {
    expect(normalizeGitHubAppPrivateKey(pkcs1.replace(/-----END[\s\S]*/, ''))).toBeNull()
  })

  it('BEGIN と END のラベルが一致しない鍵は拒否する', () => {
    const mismatched = pkcs1.replace('-----END RSA PRIVATE KEY-----', '-----END PRIVATE KEY-----')
    expect(normalizeGitHubAppPrivateKey(mismatched)).toBeNull()
  })

  it('上限を超える長さの入力は即座に拒否する', () => {
    const oversized = `-----BEGIN RSA PRIVATE KEY-----\n${'A'.repeat(GITHUB_PRIVATE_KEY_MAX_LENGTH)}`
    expect(normalizeGitHubAppPrivateKey(oversized)).toBeNull()
  })

  it('END マーカーのない巨大な入力でも即座に返る（ReDoS 対策）', () => {
    // 正規表現でのバックトラックが起きると入力長に対して二次オーダーで遅くなる
    const hostile = `-----BEGIN RSA PRIVATE KEY-----\n${'A'.repeat(GITHUB_PRIVATE_KEY_MAX_LENGTH - 100)}`
    const startedAt = process.hrtime.bigint()
    expect(normalizeGitHubAppPrivateKey(hostile)).toBeNull()
    const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000
    expect(elapsedMs).toBeLessThan(100)
  })

  it('本文が base64 でない鍵は拒否する', () => {
    expect(
      normalizeGitHubAppPrivateKey(
        '-----BEGIN RSA PRIVATE KEY-----\nこれは鍵ではない!\n-----END RSA PRIVATE KEY-----',
      ),
    ).toBeNull()
  })

  it('本文が空の鍵は拒否する', () => {
    expect(
      normalizeGitHubAppPrivateKey('-----BEGIN RSA PRIVATE KEY-----\n-----END RSA PRIVATE KEY-----'),
    ).toBeNull()
  })

  it('RSA 以外の鍵は拒否する', () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const ecPem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
    expect(normalizeGitHubAppPrivateKey(ecPem)).toBeNull()
  })

  it('パスフレーズ付きの鍵は拒否する', () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const encrypted = privateKey.export({
      type: 'pkcs8',
      format: 'pem',
      cipher: 'aes-256-cbc',
      passphrase: 'secret',
    }) as string
    expect(normalizeGitHubAppPrivateKey(encrypted)).toBeNull()
  })
})

describe('githubPrivateKeyFingerprint', () => {
  it('GitHub App 設定ページと同じ形式（公開鍵 DER の SHA-256 を base64）を返す', () => {
    const fp = githubPrivateKeyFingerprint(pkcs1)
    // SHA-256（32 バイト）の base64 = 44 文字
    expect(fp).toMatch(/^[A-Za-z0-9+/]{43}=$/)
  })

  it('GitHub がドキュメントで案内する openssl コマンドと同じ値になる', () => {
    // openssl rsa -in key.pem -pubout -outform DER | openssl sha256 -binary | openssl base64
    const publicKeyDer = createPublicKey(pkcs1).export({ type: 'spki', format: 'der' })
    const expected = createHash('sha256').update(publicKeyDer).digest('base64')

    expect(githubPrivateKeyFingerprint(pkcs1)).toBe(expected)
  })

  it('同じ鍵なら表記（PKCS#1 / PKCS#8 / literal \\n）が違っても同じ値になる', () => {
    const escaped = pkcs1.replaceAll('\n', '\\n')
    expect(githubPrivateKeyFingerprint(pkcs1)).toBe(githubPrivateKeyFingerprint(pkcs8))
    expect(githubPrivateKeyFingerprint(pkcs1)).toBe(githubPrivateKeyFingerprint(escaped))
  })

  it('別の鍵なら値が変わる（ローテーション検知）', () => {
    const { pkcs1: otherKey } = generateRsaPems()
    expect(githubPrivateKeyFingerprint(pkcs1)).not.toBe(githubPrivateKeyFingerprint(otherKey))
  })

  it('パースできない鍵は null を返す', () => {
    expect(githubPrivateKeyFingerprint('not a key')).toBeNull()
  })
})
