import { describe, expect, it } from 'vitest'
import { createOwnerResolver, ownerLabelKeysFromConfig, ownerLabelsFromTags, supportsOwnerLabels } from './owner-labels'

const keys = { team: 'team', admin: 'owner' }
const directory = {
  teams: [
    { id: 't-platform', name: 'Platform Team' },
    { id: 't-sre', name: '決済チーム' },
    { id: 't-cpp', name: 'C++' },
    { id: 't-csharp', name: 'C#' },
  ],
  users: [
    { id: 'u-taro', email: 'taro.yamada@example.com' },
    { id: 'u-hana', email: 'Hana@example.com' },
    { id: 'u-ken-a', email: 'ken@example.com' },
    { id: 'u-ken-b', email: 'ken@example.org' },
  ],
}
const resolve = createOwnerResolver(directory, keys)

describe('ownerLabelKeysFromConfig', () => {
  it('前後の空白を落とし、未設定・空・長すぎる値は null にする', () => {
    expect(ownerLabelKeysFromConfig({ teamLabelKey: ' team ', adminLabelKey: '' })).toEqual({ team: 'team', admin: null })
    expect(ownerLabelKeysFromConfig({ teamLabelKey: 'a'.repeat(129) })).toEqual({ team: null, admin: null })
    expect(ownerLabelKeysFromConfig(null)).toEqual({ team: null, admin: null })
  })
})

describe('supportsOwnerLabels', () => {
  it('ラベルを付けられる接続先だけ true', () => {
    expect(['gcp', 'aws', 'onepassword'].every(supportsOwnerLabels)).toBe(true)
    expect(['github', 'cloudflare', 'devin'].some(supportsOwnerLabels)).toBe(false)
  })
})

describe('ownerLabelsFromTags', () => {
  it('「/」「:」「=」で区切ったタグをキーと値に分け、キーが違うタグは無視する', () => {
    expect(ownerLabelsFromTags(['seiton', 'Team/platform', 'team', 'teammate/x', 'owner:a@example.com', 'owner=b'], keys)).toEqual([
      { key: 'team', value: 'platform' },
      { key: 'owner', value: 'a@example.com' },
      { key: 'owner', value: 'b' },
    ])
  })
})

describe('createOwnerResolver', () => {
  const team = (value: string) => resolve([{ key: 'team', value }])
  const admin = (value: string) => resolve([{ key: 'owner', value }])

  it.each(['Platform Team', 'platform-team', 'platform_team'])('チーム名「%s」を記号の違いを無視して照合する', (value) => {
    expect(team(value).teamId).toBe('t-platform')
  })

  it('日本語のチーム名も照合する', () => {
    expect(team('決済チーム').teamId).toBe('t-sre')
  })

  it('記号だけが違うチームは、名前が完全に一致すれば決まり、しなければ決めない', () => {
    expect(team('c++').teamId).toBe('t-cpp')
    expect(team('c')).toEqual({ teamId: null, adminUserIds: [], unresolved: [{ key: 'team', value: 'c', reason: 'ambiguous' }] })
  })

  it.each(['taro.yamada@example.com', 'taro-yamada', 'taro_yamada', 'taro_yamada_example_com'])(
    '管理者「%s」をメールアドレスと照合する',
    (value) => {
      expect(admin(value).adminUserIds).toEqual(['u-taro'])
    },
  )

  it('メールアドレスの大文字小文字を区別しない', () => {
    expect(admin('HANA@example.com').adminUserIds).toEqual(['u-hana'])
  })

  it('ドメインだけが違う人には割り当てない', () => {
    expect(admin('taro.yamada@example.net').unresolved).toEqual([
      { key: 'owner', value: 'taro.yamada@example.net', reason: 'not_found' },
    ])
  })

  it('@ より前が同じ人が 2 人いれば決めず、ドメインまで書けば決まる', () => {
    expect(admin('ken').unresolved).toEqual([{ key: 'owner', value: 'ken', reason: 'ambiguous' }])
    expect(admin('ken-example-org').adminUserIds).toEqual(['u-ken-b'])
  })

  it('管理者は複数書け、見つかった人だけを重複なく設定する', () => {
    const result = resolve([
      { key: 'owner', value: 'hana, taro-yamada nobody' },
      { key: 'Owner', value: 'hana@example.com' },
    ])
    expect(result.adminUserIds).toEqual(['u-hana', 'u-taro'])
    expect(result.unresolved).toEqual([{ key: 'owner', value: 'nobody', reason: 'not_found' }])
  })

  it('記録に残さない値は、照合には使うが結果に含めない', () => {
    const result = resolve([{ key: 'owner', value: 'hana sk-secret', confidential: true }])
    expect(result.adminUserIds).toEqual(['u-hana'])
    expect(result.unresolved).toEqual([{ key: 'owner', value: null, reason: 'not_found' }])
  })

  it('空の値・記号だけの値・関係のないキーでは何も設定しない', () => {
    expect(resolve([{ key: 'team', value: ' ' }, { key: 'env', value: 'platform-team' }])).toEqual({
      teamId: null,
      adminUserIds: [],
      unresolved: [],
    })
    expect(team('--').teamId).toBeNull()
  })

  it('キーが未設定なら読み取らない', () => {
    const off = createOwnerResolver(directory, { team: null, admin: null })
    expect(off([{ key: 'team', value: 'platform-team' }, { key: 'owner', value: 'hana' }])).toEqual({
      teamId: null,
      adminUserIds: [],
      unresolved: [],
    })
  })
})
