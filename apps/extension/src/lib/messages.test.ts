import { describe, expect, it } from 'vitest'
import { isFromExtensionPage } from './messages'

describe('isFromExtensionPage', () => {
  it.each([
    ['popup', { id: 'abc', url: 'chrome-extension://abc/popup.html' }, true],
    // content script は同じ拡張 ID を名乗るが、url は注入先のページになる
    ['注入した content script', { id: 'abc', url: 'https://app.notion.com/developers/tokens' }, false],
    ['別の拡張', { id: 'xyz', url: 'chrome-extension://xyz/popup.html' }, false],
    ['url なし', { id: 'abc' }, false],
  ])('%s', (_label, sender, expected) => {
    expect(isFromExtensionPage(sender, 'abc')).toBe(expected)
  })
})
