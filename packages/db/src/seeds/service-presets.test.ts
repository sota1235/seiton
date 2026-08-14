import { describe, it, expect } from 'vitest'
import { PRESET_SERVICES } from './service-presets-catalog'
import { LOCATION_TYPE_KEYS } from '../location-type-keys'

// upsert の conflict target（name / (servicePresetId, name)）と location key の
// グローバル unique 制約を前提とするため、カタログ自体の不変条件をここで守る
describe('PRESET_SERVICES カタログの不変条件', () => {
  it('サービス名が重複していない', () => {
    const names = PRESET_SERVICES.map((s) => s.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('サービスの displayOrder が重複していない', () => {
    const orders = PRESET_SERVICES.map((s) => s.displayOrder)
    expect(new Set(orders).size).toBe(orders.length)
  })

  it.each(PRESET_SERVICES.map((s) => [s.name, s] as const))(
    '%s: キータイプ / ロケーションタイプの name と displayOrder がサービス内で重複していない',
    (_name, service) => {
      for (const types of [service.keyTypes, service.locationTypes]) {
        const names = types.map((t) => t.name)
        expect(new Set(names).size).toBe(names.length)
        const orders = types.map((t) => t.displayOrder)
        expect(new Set(orders).size).toBe(orders.length)
      }
    },
  )

  it('ロケーションタイプの key がサービスを跨いで重複していない（DB のグローバル unique 制約）', () => {
    const keys = PRESET_SERVICES.flatMap((s) => s.locationTypes.map((lt) => lt.key))
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('ロケーションタイプの key はすべて LOCATION_TYPE_KEYS に定義済み', () => {
    const registered = new Set<string>(Object.values(LOCATION_TYPE_KEYS))
    for (const s of PRESET_SERVICES) {
      for (const lt of s.locationTypes) {
        expect(registered, `${s.name} / ${lt.name} の key '${lt.key}'`).toContain(lt.key)
      }
    }
  })

  it('name / key がカラム上限（varchar(100) / varchar(50)）に収まる', () => {
    for (const s of PRESET_SERVICES) {
      expect(s.name.length).toBeLessThanOrEqual(100)
      for (const kt of s.keyTypes) expect(kt.name.length).toBeLessThanOrEqual(100)
      for (const lt of s.locationTypes) {
        expect(lt.name.length).toBeLessThanOrEqual(100)
        expect(lt.key.length).toBeLessThanOrEqual(50)
      }
    }
  })
})
