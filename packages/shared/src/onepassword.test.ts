import { describe, expect, it } from 'vitest'
import {
  ONEPASSWORD_SYNC_TAG_MAX_LENGTH,
  normalizeOnePasswordAccountUrl,
  normalizeOnePasswordSyncTag,
  onepasswordServiceAccountsUrl,
  onepasswordTagMatches,
  onepasswordVaultItemUrl,
} from './onepassword'

describe('normalizeOnePasswordSyncTag', () => {
  it('前後の空白を落とす', () => {
    expect(normalizeOnePasswordSyncTag('  seiton ')).toBe('seiton')
  })

  it('大文字小文字は保持する（照合側で無視する）', () => {
    expect(normalizeOnePasswordSyncTag('Seiton')).toBe('Seiton')
  })

  it('空・空白のみは null', () => {
    expect(normalizeOnePasswordSyncTag('')).toBeNull()
    expect(normalizeOnePasswordSyncTag('   ')).toBeNull()
  })

  it('長すぎる値は null', () => {
    expect(normalizeOnePasswordSyncTag('a'.repeat(ONEPASSWORD_SYNC_TAG_MAX_LENGTH + 1))).toBeNull()
  })
})

describe('onepasswordTagMatches', () => {
  it('完全一致で true', () => {
    expect(onepasswordTagMatches(['seiton', 'infra'], 'seiton')).toBe(true)
  })

  it('大文字小文字は区別しない', () => {
    expect(onepasswordTagMatches(['Seiton'], 'seiton')).toBe(true)
    expect(onepasswordTagMatches(['seiton'], 'SEITON')).toBe(true)
  })

  it('部分一致では false', () => {
    expect(onepasswordTagMatches(['seiton-prod'], 'seiton')).toBe(false)
  })

  it('タグなし・同期タグが空のときは false', () => {
    expect(onepasswordTagMatches([], 'seiton')).toBe(false)
    expect(onepasswordTagMatches(['seiton'], '  ')).toBe(false)
  })
})

describe('normalizeOnePasswordAccountUrl', () => {
  it('オリジンのみを返す（パス・クエリを落とす）', () => {
    expect(normalizeOnePasswordAccountUrl('https://my.1password.com/vaults/abc?x=1')).toBe(
      'https://my.1password.com',
    )
  })

  it('スキーム省略は https として解釈する', () => {
    expect(normalizeOnePasswordAccountUrl('my.1password.com')).toBe('https://my.1password.com')
  })

  it('末尾スラッシュを落とす', () => {
    expect(normalizeOnePasswordAccountUrl('https://my.1password.com/')).toBe(
      'https://my.1password.com',
    )
  })

  it('https 以外は null', () => {
    expect(normalizeOnePasswordAccountUrl('http://my.1password.com')).toBeNull()
  })

  it('URL として不正な値・ドットを含まないホストは null', () => {
    expect(normalizeOnePasswordAccountUrl('https://')).toBeNull()
    expect(normalizeOnePasswordAccountUrl('localhost')).toBeNull()
    expect(normalizeOnePasswordAccountUrl('')).toBeNull()
  })
})

describe('URL 組み立て', () => {
  it('onepasswordVaultItemUrl は vault / item を URL エンコードする', () => {
    expect(onepasswordVaultItemUrl('https://my.1password.com', 'vault-1', 'item/1')).toBe(
      'https://my.1password.com/vaults/vault-1/allitems/item%2F1',
    )
  })

  it('onepasswordServiceAccountsUrl は Service Account 管理ページを返す', () => {
    expect(onepasswordServiceAccountsUrl('https://my.1password.com')).toBe(
      'https://my.1password.com/developer/infrastructure/serviceaccounts',
    )
  })
})
