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
  | { type: 'seiton:preview'; payload: SyncPayload }
  | { type: 'seiton:apply'; payload: SyncApplyPayload }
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

export function isExtractionResultMessage(message: unknown): message is ExtractionResultMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as { type?: unknown }).type === 'seiton:extraction-result'
  )
}
