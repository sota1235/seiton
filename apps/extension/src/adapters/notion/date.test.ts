import { describe, expect, it } from 'vitest'
import { parseNotionDate } from './date'

const NOW = new Date(2026, 11, 27, 1, 30)

describe('parseNotionDate', () => {
  it.each([
    ['2026年12月7日', '2026-12-07'],
    ['Dec 7, 2026', '2026-12-07'],
    ['December 7, 2026', '2026-12-07'],
    ['たった今', '2026-12-27'],
    ['just now', '2026-12-27'],
    ['昨日', '2026-12-26'],
    ['30分前', '2026-12-27'],
    ['2時間前', '2026-12-26'],
    ['3日前', '2026-12-24'],
    ['3 days ago', '2026-12-24'],
  ])('%s を %s と読む', (text, expected) => {
    expect(parseNotionDate(text, NOW)).toBe(expected)
  })

  it.each(['—', '', '2026年2月30日', 'il y a 3 jours', '先週'])('読めない表示（%j）は null にする', (text) => {
    expect(parseNotionDate(text, NOW)).toBeNull()
  })
})
