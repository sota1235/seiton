import type { SyncCandidate } from '@seiton/shared'
import type { ScanSuccess } from './messages'
import { syncPayloadSchema, type SyncPayload } from '../schemas/sync-payload'

/**
 * スキャン結果からサーバー送信用ペイロードを組み立てる。
 * metadata（popup 表示専用）を落とし、送信前にクライアント側でもスキーマ検証する
 */
export function buildSyncPayload(scan: ScanSuccess): SyncPayload {
  if (!scan.extraction.ok) {
    throw new Error('Cannot build payload from a failed extraction')
  }

  const candidates: SyncCandidate[] = scan.extraction.credentials.map((c) => ({
    externalId: c.externalId,
    displayName: c.displayName,
    keyTypeName: c.keyTypeName,
    identifierHint: c.identifierHint,
    configUrl: c.configUrl,
  }))

  return syncPayloadSchema.parse({
    source: scan.adapter.id,
    adapterVersion: scan.adapter.version,
    servicePresetName: scan.adapter.servicePresetName,
    candidates,
  })
}
