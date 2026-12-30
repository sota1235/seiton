import type { SyncApplyResult, SyncPreviewResult } from '@seiton/shared'
import type { ExtractionResult } from '../adapters/types'
import type { SessionInfo } from './api-client'
import type { DiagnosticsReport } from './diagnostics'
import type { SyncApplyPayload, SyncPayload } from '../schemas/sync-payload'

// popup ↔ background の型付きメッセージ。
// seiton への fetch はすべて background 経由で行う（実装箇所の一元化）

export type BackgroundRequest =
  | { type: 'seiton:session' }
  | { type: 'seiton:scan'; tabId: number }
  | { type: 'seiton:preview'; adapterId: string; payload: SyncPayload }
  | { type: 'seiton:apply'; adapterId: string; payload: SyncApplyPayload }
  | { type: 'seiton:diagnose' }

export type ScanSuccess = {
  extraction: ExtractionResult
  adapter: { id: string; version: number; servicePresetName: string }
}

export type BackgroundResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: { message: string; status: number | null; code: string | null } }

export type SessionResponse = BackgroundResponse<SessionInfo>
export type ScanResponse = BackgroundResponse<ScanSuccess>
export type PreviewResponse = BackgroundResponse<SyncPreviewResult>
export type ApplyResponse = BackgroundResponse<{ result: SyncApplyResult }>
export type DiagnoseResponse = BackgroundResponse<DiagnosticsReport>

/** 注入された extractor content script が background へ返す結果メッセージ */
export type ExtractionResultMessage = {
  type: 'seiton:extraction-result'
  result: ExtractionResult
  url: string
}

/** 案内カード（content script）のボタン。open: popup を開く / snooze: しばらく出さない / hide: ずっと出さない */
export type PromptAction = 'open' | 'snooze' | 'hide'
export type PromptActionMessage = { type: 'seiton:prompt-action'; action: PromptAction }

/** background が案内カードを消すときに送る。adapterIds があれば、そのページのカードだけを消す */
export type HidePromptMessage = { type: 'seiton:hide-prompt'; adapterIds?: string[] }

export function isPromptActionMessage(message: unknown): message is PromptActionMessage {
  const { type, action } = (message ?? {}) as { type?: unknown; action?: unknown }
  return type === 'seiton:prompt-action' && (action === 'open' || action === 'snooze' || action === 'hide')
}

export function isExtractionResultMessage(message: unknown): message is ExtractionResultMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as { type?: unknown }).type === 'seiton:extraction-result'
  )
}

/** 拡張自身の画面（popup など）からのメッセージか。ページに注入した content script は含まない */
export function isFromExtensionPage(sender: { id?: string; url?: string }, extensionId: string): boolean {
  return sender.id === extensionId && (sender.url?.startsWith(`chrome-extension://${extensionId}/`) ?? false)
}
