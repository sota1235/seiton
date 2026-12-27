import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { DEFAULT_EXTENSION_ID } from '@seiton/shared'
import { DEFAULT_EXTENSION_KEY } from './extension-id'

describe('DEFAULT_EXTENSION_ID', () => {
  it('公開鍵から Chrome が算出する拡張 ID と一致する', () => {
    // Chrome は公開鍵（DER）の SHA-256 の先頭 32 桁を、0-f → a-p に置き換えて ID にする
    const hash = createHash('sha256').update(Buffer.from(DEFAULT_EXTENSION_KEY, 'base64')).digest('hex')
    const id = [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')

    expect(id).toBe(DEFAULT_EXTENSION_ID)
  })
})
