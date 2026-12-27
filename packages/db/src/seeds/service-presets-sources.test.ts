import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { PRESET_SERVICES } from './service-presets-catalog'

type PresetSource = {
  lastVerified: string | null
  credentialDocs: string[]
  changelogs: string[]
  excluded: { name: string; reason: string }[]
}

// プリセットの確認先と最終確認日。利用者に見せる情報ではないため、カタログではなく
// 点検用の skill（.claude/skills/preset-maintenance）の隣に置いている
const sources = JSON.parse(
  readFileSync(
    new URL('../../../../.claude/skills/preset-maintenance/sources.json', import.meta.url),
    'utf8',
  ),
) as Record<string, PresetSource>

describe('プリセットの確認先（sources.json）', () => {
  it('カタログのサービスと過不足がない', () => {
    // seiton 自身は外部サービスではないため、追いかける仕様がない
    const expected = PRESET_SERVICES.map((s) => s.name).filter((name) => name !== 'seiton')
    expect(Object.keys(sources).sort()).toEqual(expected.sort())
  })

  it.each(Object.entries(sources))('%s: 確認先と確認日の形式が正しい', (_name, source) => {
    expect(source.credentialDocs.length).toBeGreaterThan(0)
    for (const url of [...source.credentialDocs, ...source.changelogs]) {
      expect(new URL(url).protocol).toBe('https:')
    }
    for (const { name, reason } of source.excluded) {
      expect(name).not.toBe('')
      expect(reason).not.toBe('')
    }
    if (source.lastVerified !== null) {
      // 2026-02-30 のような存在しない日付は、変換すると別の日付になる
      expect(source.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(new Date(source.lastVerified).toISOString().slice(0, 10)).toBe(source.lastVerified)
    }
  })
})
