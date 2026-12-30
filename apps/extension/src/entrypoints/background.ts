import { defineBackground } from 'wxt/utils/define-background'
import { adapters, findAdapter } from '../adapters/registry'
import { ApiError, SeitonApiClient } from '../lib/api-client'
import { getBaseUrl } from '../lib/config'
import { runDiagnostics } from '../lib/diagnostics'
import { releaseCookiesPermission } from '../lib/permissions'
import {
  isExtractionResultMessage,
  isFromExtensionPage,
  isPromptActionMessage,
  type BackgroundRequest,
  type BackgroundResponse,
  type ScanSuccess,
} from '../lib/messages'
import type { SyncPayload } from '../schemas/sync-payload'
import { handlePermissionsRemoved, handlePromptAction, hidePrompts, openPromptStore, updatePrompt } from '../lib/prompt-controller'
import { isNothingToSync, SNOOZE_MS, type PromptRecord } from '../lib/sync-prompt'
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

/**
 * 案内の記録を更新し、要らなくなったカードを消す。案内は補助なので、失敗しても待たせても、
 * 同期の結果を popup に返すのを妨げない（凍結されたタブは、メッセージにいつまでも応答しないことがある）
 */
function updatePromptRecord(adapterId: string, patch: PromptRecord): void {
  void (async () => {
    await (await openPromptStore()).update(adapterId, patch)
    await hidePrompts([adapterId])
  })().catch((err: unknown) => console.error('同期の案内の記録を更新できませんでした', err))
}

function recordConfirmed({ adapterId, payload }: { adapterId: string; payload: SyncPayload }): void {
  // 読み取れなかった行に未同期のキーがあるかもしれないため、確認したことにしない
  if (!payload.partial) updatePromptRecord(adapterId, { confirmedAt: Date.now() })
}


async function handleRequest(request: BackgroundRequest): Promise<BackgroundResponse<unknown>> {
  try {
    switch (request.type) {
      case 'seiton:session': {
        const client = await makeClient()
        const session = await client.getSession()
        await openPromptStore()
          .then((store) => store.rememberUser(session.user.id))
          .catch((err: unknown) => console.error('ユーザーを記録できませんでした', err))
        return { ok: true, data: session }
      }
      case 'seiton:scan': {
        const scan = await scanTab(request.tabId)
        // キーが 1 件もないページもここに来る。何度開いても同じ結果なので、しばらく案内を出さない
        if (!scan.extraction.ok && scan.extraction.error === 'PARSE_FAILED') {
          updatePromptRecord(scan.adapter.id, { snoozedUntil: Date.now() + SNOOZE_MS })
        }
        return { ok: true, data: scan }
      }
      case 'seiton:preview': {
        const client = await makeClient()
        const preview = await client.previewSync(request.payload)
        // 差分がなければ同期ボタンを押せないため、確かめた時点で済んだことにする
        if (isNothingToSync(preview)) recordConfirmed(request)
        return { ok: true, data: preview }
      }
      case 'seiton:apply': {
        const client = await makeClient()
        const applied = await client.applySync(request.payload)
        recordConfirmed(request)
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
        }).finally(() => releaseCookiesPermission())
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
    // cookies が必須だったバージョン（0.0.8 以前）から更新すると、任意に変えても許可が残る
    void releaseCookiesPermission()
  })
  // 診断の途中で中断され、返せなかった場合に備える
  chrome.runtime.onStartup.addListener(() => void releaseCookiesPermission())

  // SaaS のページに注入したスクリプトから、接続先などの保存内容に触れられないようにする
  void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })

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
