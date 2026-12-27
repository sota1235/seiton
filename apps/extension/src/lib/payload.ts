import type { SyncCandidate } from '@seiton/shared'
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

  return syncPayloadSchema.parse({
    source: findAdapterById(scan.adapter.id)?.personal ? `${scan.adapter.id}:${userId}` : scan.adapter.id,
    adapterVersion: scan.adapter.version,
    servicePresetName: scan.adapter.servicePresetName,
    candidates,
  })
}
