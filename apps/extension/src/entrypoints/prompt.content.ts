import { defineContentScript } from 'wxt/utils/define-content-script'
import { findListAdapter } from '../adapters/registry'
import type { HidePromptMessage, PromptAction, PromptActionMessage } from '../lib/messages'
import { mountPromptCard } from '../lib/prompt-card'

type Shown = { adapterId: string; dispose: () => void }
const shared = globalThis as typeof globalThis & { __seitonPrompt?: Shown }

// 同期の案内カード。manifest には登録せず、利用者が案内をオンにしたサービスの
// 対象ページで、案内を出す時期のときだけ background が注入する。ページの内容は読まない
export default defineContentScript({
  registration: 'runtime',
  matches: [],
  main() {
    const adapter = findListAdapter(location.href)
    // 同じページで読み込み完了が何度も届くことがあるため、出ているものはそのままにする
    if (shared.__seitonPrompt?.adapterId === adapter?.id) return
    shared.__seitonPrompt?.dispose()
    if (!adapter) return

    const onMessage = (message: unknown) => {
      const { type, adapterIds } = message as HidePromptMessage
      if (type === 'seiton:hide-prompt' && (adapterIds?.includes(adapter.id) ?? true)) dispose()
    }
    const onAction = async (action: PromptAction) => {
      if (action !== 'open') dispose()
      const message: PromptActionMessage = { type: 'seiton:prompt-action', action }
      const opened = await chrome.runtime.sendMessage(message).catch(() => false)
      if (action !== 'open') return
      if (opened === true) dispose()
      else card.showOpenFailure()
    }
    const card = mountPromptCard(document, adapter.servicePresetName, (action) => void onAction(action))
    const dispose = () => {
      card.remove()
      chrome.runtime.onMessage.removeListener(onMessage)
      delete shared.__seitonPrompt
    }
    chrome.runtime.onMessage.addListener(onMessage)
    shared.__seitonPrompt = { adapterId: adapter.id, dispose }
  },
})
