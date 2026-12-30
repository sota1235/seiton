import { defineBackground } from 'wxt/utils/define-background'
import { adapters, findAdapter } from '../adapters/registry'
import { ApiError, SeitonApiClient } from '../lib/api-client'
import { getBaseUrl } from '../lib/config'
import { runDiagnostics } from '../lib/diagnostics'
import {
  isExtractionResultMessage,
  isFromExtensionPage,
  isPromptActionMessage,
  type BackgroundRequest,
  type BackgroundResponse,
  type ScanSuccess,
} from '../lib/messages'
import { handlePermissionsRemoved, handlePromptAction, openPromptStore, updatePrompt } from '../lib/prompt-controller'
import { isNothingToSync } from '../lib/sync-prompt'
import { registerTargetPageIcon } from '../lib/target-page-icon'

const EXTRACTION_TIMEOUT_MS = 10_000

function toErrorResponse(err: unknown): BackgroundResponse<never> {
  if (err instanceof ApiError) {
    return { ok: false, error: { message: err.message, status: err.status, code: err.code } }
  }
  const message = err instanceof Error ? err.message : String(err)
  return { ok: false, error: { message, status: null, code: null } }
}

async function makeClient(): Promise<SeitonApiClient> {
  return new SeitonApiClient(await getBaseUrl())
}

/**
 * extractor content script を対象タブに注入し、抽出結果メッセージを待つ。
 * activeTab 権限により、ユーザーが popup を開いたタブへは host_permissions なしで
 * 注入できる（SaaS ドメインの常時権限を持たない）
 */
async function scanTab(tabId: number): Promise<ScanSuccess> {
  const tab = await chrome.tabs.get(tabId)
  const adapter = tab.url ? findAdapter(tab.url) : null
  if (!adapter) {
    throw new Error('このページに対応するアダプタがありません')
  }

  const resultPromise = new Promise<ScanSuccess>((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.runtime.onMessage.removeListener(listener)
      reject(new Error('ページの解析がタイムアウトしました'))
    }, EXTRACTION_TIMEOUT_MS)

    const listener = (message: unknown, sender: chrome.runtime.MessageSender) => {
      if (!isExtractionResultMessage(message)) return
      if (sender.tab?.id !== tabId) return
      clearTimeout(timer)
      chrome.runtime.onMessage.removeListener(listener)
      resolve({
        extraction: message.result,
        adapter: {
          id: adapter.id,
          version: adapter.version,
          servicePresetName: adapter.servicePresetName,
        },
      })
    }
    chrome.runtime.onMessage.addListener(listener)
  })

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content-scripts/extractor.js'],
  })

  return resultPromise
}

async function recordConfirmed(adapterId: string): Promise<void> {
  await (await openPromptStore()).update(adapterId, { confirmedAt: Date.now() })
}

async function handleRequest(request: BackgroundRequest): Promise<BackgroundResponse<unknown>> {
  try {
    switch (request.type) {
      case 'seiton:session': {
        const client = await makeClient()
        const session = await client.getSession()
        await (await openPromptStore()).rememberUser(session.user.id)
        return { ok: true, data: session }
      }
      case 'seiton:scan': {
        return { ok: true, data: await scanTab(request.tabId) }
      }
      case 'seiton:preview': {
        const client = await makeClient()
        const preview = await client.previewSync(request.payload)
        // 差分がなければ同期ボタンを押せないため、確かめた時点で済んだことにする
        if (isNothingToSync(preview)) await recordConfirmed(request.adapterId)
        return { ok: true, data: preview }
      }
      case 'seiton:apply': {
        const client = await makeClient()
        const applied = await client.applySync(request.payload)
        await recordConfirmed(request.adapterId)
        return { ok: true, data: applied }
      }
      case 'seiton:diagnose': {
        const baseUrl = await getBaseUrl()
        // cookies 権限は popup が診断の直前に得る。終わったら返し、案内のために許可した
        // SaaS の Cookie まで読める状態を残さない
        const report = await runDiagnostics(baseUrl, {
          fetchFn: fetch,
          permissionsContains: (origins) => chrome.permissions.contains({ origins }),
          // 未分割の Cookie と、接続先サイト自身を top-level とする分割 Cookie の両方を見る
          getCookies: async (url) => {
            if (!chrome.cookies) throw new Error('cookies 権限が許可されていません')
            const plain = await chrome.cookies.getAll({ url })
            const partitioned = await chrome.cookies.getAll({ url, partitionKey: { topLevelSite: new URL(url).origin } })
            return [...plain, ...partitioned]
          },
          extensionVersion: chrome.runtime.getManifest().version,
          extensionOrigin: new URL(chrome.runtime.getURL('/')).origin,
        }).finally(() => chrome.permissions.remove({ permissions: ['cookies'] }).catch(() => false))
        return { ok: true, data: report }
      }
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}

export default defineBackground(() => {
  // インストール時と更新時に登録し直す（対象ページはアダプタの追加で変わる）
  chrome.runtime.onInstalled.addListener(() => {
    void registerTargetPageIcon(adapters).catch((err: unknown) => {
      console.error('対象ページのアイコンを登録できませんでした', err)
    })
  })

  // ページ内遷移（SPA）でも、読み込みが終わると complete が届く
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== 'complete') return
    void updatePrompt(tabId, tab.url).catch((err: unknown) => {
      console.error('同期の案内を更新できませんでした', err)
    })
  })

  chrome.permissions.onRemoved.addListener(({ origins }) => {
    void handlePermissionsRemoved(origins ?? [])
  })

  chrome.runtime.onMessage.addListener(
    (message: unknown, sender, sendResponse: (response: BackgroundResponse<unknown> | boolean) => void) => {
      if (isPromptActionMessage(message)) {
        void handlePromptAction(message.action, sender.tab)
          .catch(() => false)
          .then(sendResponse)
        return true
      }

      const type = (message as { type?: unknown } | null)?.type
      if (typeof type !== 'string' || !type.startsWith('seiton:') || type === 'seiton:extraction-result') {
        return false
      }
      // seiton への読み書きは拡張の画面からだけ受け付ける。SaaS のページで動く content script に
      // なりすまされても、承認なしに同期されないようにする
      if (!isFromExtensionPage(sender, chrome.runtime.id)) return false
      void handleRequest(message as BackgroundRequest).then(sendResponse)
      // 非同期で sendResponse を呼ぶため true を返しチャネルを維持する
      return true
    },
  )
})
