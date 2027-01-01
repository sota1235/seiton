import { describe, expect, it } from 'vitest'
import { adapters, findAdapter } from '../adapters/registry'
import { targetPagePatterns } from './target-page-icon'

const patterns = targetPagePatterns(adapters).map((pattern) => new RegExp(pattern))

describe('targetPagePatterns', () => {
  // アイコンが変わるのに popup が「対応していない」と表示する（またはその逆の）ページを作らない
  it.each([
    ['https://app.notion.com/developers/connections', true],
    ['https://app.notion.com/developers/tokens/', true],
    ['https://www.notion.so/my-integrations//', true],
    ['https://app.notion.com/developers/connections/abc', true],
    ['https://app.notion.com/developers/connections/abc/', true],
    ['https://app.notion.com/developers/connections/abc/edit', false],
    ['https://app.notion.com/developers/tokens/abc', false],
    ['https://www.notion.so/my-integrations/internal/abc', false],
    ['https://app.notion.com/developers', false],
    ['https://appXnotion.com/developers/tokens', false],
    ['https://example.com/https://app.notion.com/developers/tokens', false],
  ])('popup と同じ判定をする: %s', (url, expected) => {
    expect(patterns.some((pattern) => pattern.test(url))).toBe(expected)
    expect(findAdapter(url) !== null).toBe(expected)
  })
})
