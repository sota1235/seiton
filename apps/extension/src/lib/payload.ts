import { EXTENSION_SYNC_LIMITS, type SyncCandidate } from '@seiton/shared'
import type { ScanSuccess } from './messages'
import { findAdapterById } from '../adapters/registry'
import { syncPayloadSchema, type SyncPayload } from '../schemas/sync-payload'

/**
 * スキャン結果からサーバー送信用ペイロードを組み立てる。
 * metadata（popup 表示専用）を落とし、送信前にクライアント側でもスキーマ検証する
 */
export function buildSyncPayload(scan: ScanSuccess, userId: string): SyncPayload {
  if (!scan.extraction.ok) {
    throw new Error('Cannot build payload from a failed extraction')
  }

  const candidates: SyncCandidate[] = scan.extraction.credentials.map((c) => ({
    externalId: c.externalId,
    displayName: c.displayName,
    keyTypeName: c.keyTypeName,
    identifierHint: c.identifierHint,
    configUrl: c.configUrl,
    ...(c.capabilities ? { capabilities: c.capabilities } : {}),
    ...(c.lastUsedOn ? { lastUsedOn: c.lastUsedOn } : {}),
  }))

  if (candidates.length > EXTENSION_SYNC_LIMITS.MAX_CANDIDATES) {
    throw new Error(`一度に同期できるのは ${EXTENSION_SYNC_LIMITS.MAX_CANDIDATES} 件までです（このページは ${candidates.length} 件）`)
  }

  const adapter = findAdapterById(scan.adapter.id)
  const source = scan.extraction.source ?? scan.adapter.id
  const parsed = syncPayloadSchema.safeParse({
    source: adapter?.personal ? `${source}:${userId}` : source,
    adapterVersion: scan.adapter.version,
    servicePresetName: scan.adapter.servicePresetName,
    candidates,
    // 詳細ページには 1 件しか出ないため、ほかのキーがなくなったとは判定できない
    ...(scan.extraction.warnings.length > 0 || adapter?.detailPages ? { partial: true } : {}),
    ...(adapter?.detailPages ? { detailPage: true } : {}),
  })
  if (!parsed.success) {
    // 値はシークレットの可能性があるため、項目の場所だけを示す
    const path = parsed.error.issues[0]?.path.join('.') ?? ''
    throw new Error(`ページから読み取った内容が想定と違うため、送信しませんでした（${path}）`)
  }
  return parsed.data
}
