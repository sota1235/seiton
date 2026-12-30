import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountPromptCard } from './prompt-card'

afterEach(() => vi.restoreAllMocks())

describe('mountPromptCard', () => {
  it('ページのスクリプトが作り出したクリックには反応せず、利用者のクリックだけを伝える', () => {
    const attachShadow = vi.spyOn(HTMLElement.prototype, 'attachShadow')
    const onAction = vi.fn()
    mountPromptCard(document, 'Notion', onAction)
    const root = attachShadow.mock.results[0]!.value as ShadowRoot
    const open = root.querySelector('button')!

    open.click()
    expect(onAction).not.toHaveBeenCalled()

    const trusted = new MouseEvent('click')
    Object.defineProperty(trusted, 'isTrusted', { value: true })
    open.dispatchEvent(trusted)
    expect(onAction).toHaveBeenCalledExactlyOnceWith('open')
  })
})
