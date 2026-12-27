import { describe, expect, it } from 'vitest'
import { DEMO_ORGANIZATION, DEMO_USER } from '@seiton/shared/demo'
import { PRESET_SERVICES } from '../service-presets-catalog'
import {
  DEMO_CREDENTIALS,
  DEMO_INTEGRATIONS,
  DEMO_LEAKS,
  DEMO_LOCATIONS,
  DEMO_NOTES,
  DEMO_TEAMS,
  DEMO_USERS,
} from './data'

const all = [...DEMO_USERS, ...DEMO_TEAMS, ...DEMO_INTEGRATIONS, ...DEMO_LOCATIONS, ...DEMO_NOTES, ...DEMO_CREDENTIALS, ...DEMO_LEAKS]

describe('デモデータ', () => {
  it('ID は重複せず、列の上限（36 文字）に収まる', () => {
    const ids = [DEMO_ORGANIZATION.id, ...all.map((row) => row.id)]
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.filter((id) => id.length > 36)).toEqual([])
  })

  it('閲覧者が割り当てられるユーザーがいる', () => {
    expect(DEMO_USERS).toContainEqual(DEMO_USER)
  })

  it('サービス・キータイプ・Location のタイプは、すべてプリセットにある', () => {
    const presets = new Map(PRESET_SERVICES.map((service) => [service.name, service]))
    const missing = [
      ...DEMO_CREDENTIALS.filter((c) => !presets.get(c.service)?.keyTypes.some((type) => type.name === c.keyType)),
      ...DEMO_LOCATIONS.filter((l) => !presets.get(l.service)?.locationTypes.some((type) => type.key === l.type)),
    ]
    expect(missing.map((row) => row.id)).toEqual([])
  })

  it('identifier_hint は列の上限（50 文字）に収まる', () => {
    expect(DEMO_CREDENTIALS.filter((c) => c.hint.length > 50)).toEqual([])
  })

  it('漏洩したキーは、台帳にあるものとないものの両方がある', () => {
    const hints = new Set(DEMO_CREDENTIALS.map((c) => c.hint))
    expect(new Set(DEMO_LEAKS.map((leak) => hints.has(leak.identifier)))).toEqual(new Set([true, false]))
  })

  it('メールアドレスは、実在しない example.com だけを使う', () => {
    expect(DEMO_USERS.filter((user) => !user.email.endsWith('@example.com'))).toEqual([])
  })
})
