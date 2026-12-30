import { beforeEach, describe, expect, it } from 'vitest'
import type { SyncPreviewResult } from '@seiton/shared'
import { adapters } from '../adapters/registry'
import {
  forgetDismissals,
  isNothingToSync,
  isPromptDue,
  promptOrigins,
  PromptStore,
  REMIND_AFTER_MS,
  type StorageArea,
} from './sync-prompt'

const NOW = 1_800_000_000_000

function memoryStorage(): StorageArea {
  const data: Record<string, unknown> = {}
  return {
    get: async (key) => (key === null ? { ...data } : key in data ? { [key]: data[key] } : {}),
    set: async (items) => void Object.assign(data, items),
    remove: async (keys) => keys.forEach((key) => delete data[key]),
  }
}

describe('isPromptDue', () => {
  it.each([
    ['一度も確認していない', {}, true],
    ['確認から 30 日たっていない', { confirmedAt: NOW - REMIND_AFTER_MS + 1 }, false],
    ['確認から 30 日たった', { confirmedAt: NOW - REMIND_AFTER_MS }, true],
    ['閉じてから 7 日以内', { snoozedUntil: NOW + 1 }, false],
    ['閉じてから 7 日たった', { snoozedUntil: NOW }, true],
    ['表示しないを選んだ', { hidden: true }, false],
  ])('%s', (_label, record, expected) => {
    expect(isPromptDue(record, NOW)).toBe(expected)
  })
})

describe('isNothingToSync', () => {
  const preview = (dispositions: string[], disappeared = 0) =>
    ({
      items: dispositions.map((disposition, i) => ({ externalId: String(i), disposition, changedFields: [] })),
      disappeared: Array.from({ length: disappeared }, (_, i) => ({ externalId: `gone-${i}`, displayName: null })),
    }) as unknown as SyncPreviewResult

  it.each([
    ['変更なしと重複疑いだけ', preview(['unchanged', 'possible_duplicate']), true],
    ['新規がある', preview(['unchanged', 'create']), false],
    ['更新がある', preview(['update']), false],
    ['消失がある', preview(['unchanged'], 1), false],
  ])('%s', (_label, value, expected) => {
    expect(isNothingToSync(value)).toBe(expected)
  })
})

describe('promptOrigins', () => {
  it('一覧ページの Origin だけを、重複なしで返す', () => {
    expect(promptOrigins(adapters)).toEqual(['https://app.notion.com/*', 'https://www.notion.so/*'])
  })
})

describe('PromptStore', () => {
  let storage: StorageArea
  beforeEach(() => {
    storage = memoryStorage()
  })

  it('接続先・ユーザー・ページの種類が違えば、記録を共有しない', async () => {
    const store = new PromptStore(storage, 'https://a.example.com')
    await store.rememberUser('user-1')
    await store.update('notion', { confirmedAt: NOW })

    expect(await store.get('notion')).toEqual({ confirmedAt: NOW })
    expect(await store.get('notion-pat')).toEqual({})
    expect(await new PromptStore(storage, 'https://b.example.com').get('notion')).toEqual({})
    await store.rememberUser('user-2')
    expect(await store.get('notion')).toEqual({})
  })

  it('ユーザーが分かる前に選んだ「表示しない」を、分かった後の最初のユーザーに引き継ぐ', async () => {
    const store = new PromptStore(storage, 'https://a.example.com')
    await store.update('notion', { hidden: true })

    await store.rememberUser('user-1')
    expect(await store.get('notion')).toEqual({ hidden: true })
    await store.rememberUser('user-2')
    expect(await store.get('notion')).toEqual({})
  })

  it('接続先を切り替えて戻しても、記録を見失わない', async () => {
    const a = new PromptStore(storage, 'https://a.example.com')
    await a.rememberUser('user-1')
    await a.update('notion', { hidden: true })
    await new PromptStore(storage, 'https://b.example.com').rememberUser('user-9')

    expect(await a.get('notion')).toEqual({ hidden: true })
  })

  it('案内をオフにすると、対象のサービスの「閉じる」と「表示しない」だけを忘れる', async () => {
    const store = new PromptStore(storage, 'https://a.example.com')
    await store.update('notion', { confirmedAt: NOW, snoozedUntil: NOW, hidden: true })
    await store.update('other', { hidden: true })

    await forgetDismissals(storage, ['notion'])

    expect(await store.get('notion')).toEqual({ confirmedAt: NOW })
    expect(await store.get('other')).toEqual({ hidden: true })
  })
})
