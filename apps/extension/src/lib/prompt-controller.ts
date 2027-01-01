import { adapters, findListAdapter } from '../adapters/registry'
import { getBaseUrl } from './config'
import type { HidePromptMessage, PromptAction } from './messages'
import { forgetDismissals, isPromptDue, promptOrigins, PromptStore, SNOOZE_MS } from './sync-prompt'

export async function openPromptStore(): Promise<PromptStore> {
  return new PromptStore(chrome.storage.local, await getBaseUrl())
}

async function sendHide(tabId: number, message: HidePromptMessage): Promise<void> {
  // カードを出していないページには受け手がいない
  await chrome.tabs.sendMessage(tabId, message).catch(() => undefined)
}

/** 同期した、閉じた、オフにしたなどで要らなくなったカードを、すべてのタブから消す */
export async function hidePrompts(adapterIds: string[]): Promise<void> {
  const tabs = await chrome.tabs.query({})
  await Promise.all(tabs.map((tab) => tab.id !== undefined && sendHide(tab.id, { type: 'seiton:hide-prompt', adapterIds })))
}

/** タブの読み込みとページ内遷移のたびに、案内を出すか消すかを決める */
export async function updatePrompt(tabId: number, url: string | undefined): Promise<void> {
  // 案内をオンにしていないサイトの URL は、Chrome が拡張に渡さない
  if (!url || !URL.canParse(url)) return
  const origin = `${new URL(url).origin}/*`
  if (!promptOrigins(adapters).includes(origin)) return
  // popup を開いたタブは、案内がオフでも activeTab で URL が見えるため、オンかどうかは別に確かめる
  if (!(await chrome.permissions.contains({ origins: [origin] }))) return

  const adapter = findListAdapter(url)
  if (adapter && isPromptDue(await (await openPromptStore()).get(adapter.id), Date.now())) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content-scripts/prompt.js'] })
  } else {
    await sendHide(tabId, { type: 'seiton:hide-prompt' })
  }
}

/** カードのボタンの処理。popup を開けたときだけ true を返す */
export async function handlePromptAction(action: PromptAction, tab: chrome.tabs.Tab | undefined): Promise<boolean> {
  const adapter = tab?.url ? findListAdapter(tab.url) : null
  if (!tab || !adapter) return false
  if (action === 'open') {
    await chrome.action.openPopup({ windowId: tab.windowId })
    return true
  }
  await (await openPromptStore()).update(
    adapter.id,
    action === 'hide' ? { hidden: true } : { snoozedUntil: Date.now() + SNOOZE_MS },
  )
  await hidePrompts([adapter.id])
  return false
}

/** オプションページだけでなく、Chrome の設定から権限を外したときにも呼ばれる */
export async function handlePermissionsRemoved(origins: string[]): Promise<void> {
  const removed = adapters.filter((adapter) => promptOrigins([adapter]).some((origin) => origins.includes(origin)))
  if (removed.length === 0) return
  const adapterIds = removed.map((adapter) => adapter.id)
  await Promise.all([forgetDismissals(chrome.storage.local, adapterIds), hidePrompts(adapterIds)])
}
