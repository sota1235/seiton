import { randomBytes } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { AesEncryptionProvider } from './aes-encryption'

function generateTestKey(): string {
  return randomBytes(32).toString('base64')
}

describe('AesEncryptionProvider', () => {
  it('暗号化→復号で元のテキストが復元される', async () => {
    const provider = new AesEncryptionProvider(generateTestKey())
    const plaintext = '{"type":"gcp","serviceAccountKeyJson":"secret-data"}'

    const encrypted = await provider.encrypt(plaintext)
    const decrypted = await provider.decrypt(encrypted)

    expect(decrypted).toBe(plaintext)
  })

  it('同じ平文でも暗号化結果が異なる（IV がランダム）', async () => {
    const provider = new AesEncryptionProvider(generateTestKey())
    const plaintext = 'same-plaintext'

    const encrypted1 = await provider.encrypt(plaintext)
    const encrypted2 = await provider.encrypt(plaintext)

    expect(encrypted1).not.toBe(encrypted2)
  })

  it('異なるキーでは復号できない', async () => {
    const provider1 = new AesEncryptionProvider(generateTestKey())
    const provider2 = new AesEncryptionProvider(generateTestKey())
    const plaintext = 'secret'

    const encrypted = await provider1.encrypt(plaintext)

    await expect(provider2.decrypt(encrypted)).rejects.toThrow()
  })

  it('不正な ciphertext で復号に失敗する', async () => {
    const provider = new AesEncryptionProvider(generateTestKey())

    await expect(provider.decrypt('invalid-base64-data')).rejects.toThrow()
  })

  it('短すぎる ciphertext でエラーになる', async () => {
    const provider = new AesEncryptionProvider(generateTestKey())
    const tooShort = randomBytes(10).toString('base64')

    await expect(provider.decrypt(tooShort)).rejects.toThrow('Invalid ciphertext: too short')
  })

  it('32 バイト以外のキーでエラーになる', () => {
    const shortKey = randomBytes(16).toString('base64')
    expect(() => new AesEncryptionProvider(shortKey)).toThrow('must be 32 bytes')
  })

  it('日本語や絵文字を含むテキストも正しく暗号化・復号できる', async () => {
    const provider = new AesEncryptionProvider(generateTestKey())
    const plaintext = 'テスト文字列 with emoji 🔑'

    const encrypted = await provider.encrypt(plaintext)
    const decrypted = await provider.decrypt(encrypted)

    expect(decrypted).toBe(plaintext)
  })

  it('大きなペイロード（SA Key JSON 相当）も処理できる', async () => {
    const provider = new AesEncryptionProvider(generateTestKey())
    const plaintext = JSON.stringify({
      type: 'service_account',
      project_id: 'test-project',
      private_key_id: 'key-id',
      private_key: '-----BEGIN RSA PRIVATE KEY-----\n' + 'A'.repeat(2000) + '\n-----END RSA PRIVATE KEY-----\n',
      client_email: 'test@test-project.iam.gserviceaccount.com',
      client_id: '123456789',
    })

    const encrypted = await provider.encrypt(plaintext)
    const decrypted = await provider.decrypt(encrypted)

    expect(decrypted).toBe(plaintext)
  })
})
