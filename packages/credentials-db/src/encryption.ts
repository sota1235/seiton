import type { EncryptionProvider } from './encryption-provider'
import { AesEncryptionProvider } from './aes-encryption'

let provider: EncryptionProvider | null = null

export function getEncryptionProvider(): EncryptionProvider {
  if (provider) return provider

  const method = process.env['CREDENTIAL_ENCRYPTION_METHOD'] ?? 'aes-256-gcm'
  switch (method) {
    case 'aes-256-gcm': {
      const key = process.env['CREDENTIAL_ENCRYPTION_KEY']
      if (!key) {
        throw new Error('CREDENTIAL_ENCRYPTION_KEY is required for aes-256-gcm encryption')
      }
      provider = new AesEncryptionProvider(key)
      return provider
    }
    default:
      throw new Error(`Unsupported encryption method: ${method}`)
  }
}

/** テスト用にプロバイダーをリセット */
export function resetEncryptionProvider(): void {
  provider = null
}
