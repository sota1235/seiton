import { describe, expect, it } from 'vitest'
import { LOCATION_TYPE_KEYS } from '@seiton/db/location-type-keys'
import { LOCATION_NAME_MAX_LENGTH } from '@seiton/shared'
import { buildLocationName, scannedLocationName } from './location-name'

const WORKERS = LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET

describe('buildLocationName', () => {
  it('タイプ・置き場所・シークレット名を並べる', () => {
    expect(buildLocationName(LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET, ['my-org/api', 'production'], 'KEY')).toBe(
      'Environment Secret: my-org/api / production / KEY',
    )
  })

  it('置き場所が分からなければ省く', () => {
    expect(buildLocationName(LOCATION_TYPE_KEYS.DEVIN_SECRET, [null], 'KEY')).toBe('Secret: KEY')
  })

  it('上限を超えるときは置き場所を縮め、シークレット名を残す', () => {
    const name = buildLocationName(WORKERS, ['a'.repeat(300)], 'API_KEY')
    expect([...name]).toHaveLength(LOCATION_NAME_MAX_LENGTH)
    expect(name).toMatch(/^Workers Secret: a+… \/ API_KEY$/)
  })

  it('シークレット名だけで上限を超えるときは、置き場所を省いて末尾を切る', () => {
    const name = buildLocationName(WORKERS, ['app'], '🔑'.repeat(300))
    expect([...name]).toHaveLength(LOCATION_NAME_MAX_LENGTH)
    expect(name).toMatch(/^Workers Secret: (🔑)+…$/u)
  })
})

describe('scannedLocationName', () => {
  it.each([
    ['新規', null, 'new'],
    ['名前が未設定', { name: null, rawMetadata: null }, 'new'],
    ['前回付けた名前のまま', { name: 'old', rawMetadata: { generatedName: 'old' } }, 'new'],
    ['人が付けた名前', { name: 'mine', rawMetadata: { generatedName: 'old' } }, undefined],
    ['自動の名前が付く前に人が付けた名前', { name: 'mine', rawMetadata: {} }, undefined],
  ])('%s', (_label, existing, expected) => {
    const result = scannedLocationName(existing, 'new', { a: 1 })
    expect(result.name).toBe(expected)
    expect(result.rawMetadata).toEqual({ a: 1, generatedName: 'new' })
  })
})
