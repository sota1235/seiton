import { defineBackground } from 'wxt/utils/define-background'
import { adapters, findAdapter } from '../adapters/registry'
import { ApiError, SeitonApiClient } from '../lib/api-client'
import { getBaseUrl } from '../lib/config'
import { runDiagnostics } from '../lib/diagnostics'
import {
  isExtractionResultMessage,
  type BackgroundRequest,
  type BackgroundResponse,
  type ScanSuccess,
} from '../lib/messages'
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

async function handleRequest(request: BackgroundRequest): Promise<BackgroundResponse<unknown>> {
  try {
    switch (request.type) {
      case 'seiton:session': {
        const client = await makeClient()
        return { ok: true, data: await client.getSession() }
      }
      case 'seiton:scan': {
        return { ok: true, data: await scanTab(request.tabId) }
      }
      case 'seiton:preview': {
        const client = await makeClient()
        return { ok: true, data: await client.previewSync(request.payload) }
      }
      case 'seiton:apply': {
        const client = await makeClient()
        return { ok: true, data: await client.applySync(request.payload) }
      }
      case 'seiton:diagnose': {
        const baseUrl = await getBaseUrl()
        const report = await runDiagnostics(baseUrl, {
          fetchFn: fetch,
          permissionsContains: (origins) => chrome.permissions.contains({ origins }),
          // 未分割の Cookie と、接続先サイト自身を top-level とする分割 Cookie の両方を見る
          getCookies: async (url) => {
            const plain = await chrome.cookies.getAll({ url })
            const partitioned = await chrome.cookies.getAll({ url, partitionKey: { topLevelSite: new URL(url).origin } })
            return [...plain, ...partitioned]
          },
          extensionVersion: chrome.runtime.getManifest().version,
          extensionOrigin: new URL(chrome.runtime.getURL('/')).origin,
        })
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

  chrome.runtime.onMessage.addListener(
    (message: unknown, _sender, sendResponse: (response: BackgroundResponse<unknown>) => void) => {
      const type = (message as { type?: unknown } | null)?.type
      if (typeof type !== 'string' || !type.startsWith('seiton:') || type === 'seiton:extraction-result') {
        return false
      }
      void handleRequest(message as BackgroundRequest).then(sendResponse)
      // 非同期で sendResponse を呼ぶため true を返しチャネルを維持する
      return true
    },
  )
})
