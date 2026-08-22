import { createId } from '@paralleldrive/cuid2'
import { and, desc, eq, lt, sql } from 'drizzle-orm'
import { db } from '../index'
import { scanLogs } from '../schema/scan-logs'
import { scanLogEntries } from '../schema/scan-log-entries'
import { users } from '../schema/users'

/**
 * スキャン実行ログ（scan_logs / scan_log_entries）のサービス層。
 * 仕様は docs/spec-scan-logs.md を参照。
 *
 * 書き込み系（entries の一括 INSERT・running の回収・保持期間の掃除）は
 * scanner の runScan() から、読み取り系は web の API から利用する。
 */

export type ScanLogStatus = 'running' | 'success' | 'partial' | 'failed' | 'interrupted'
export type ScanLogTrigger = 'manual' | 'scheduled'
export type ScanLogEntryLevel = 'info' | 'warn' | 'error'

/** 履歴の保持期間。超過分はスキャン実行を契機に削除する（ユーザー向けドキュメントにも明記） */
export const SCAN_LOG_RETENTION_DAYS = 90

/** これより古い running は異常終了とみなし interrupted に回収する */
export const SCAN_LOG_RUNNING_TIMEOUT_MS = 60 * 60 * 1000

export type ScanLogEntryInput = {
  sequence: number
  level: ScanLogEntryLevel
  /** 秘密情報（キー本体等）を含めないこと */
  message: string
  context?: Record<string, unknown> | null
}

const summaryFields = {
  id: scanLogs.id,
  status: scanLogs.status,
  trigger: scanLogs.trigger,
  triggeredBy: scanLogs.triggeredBy,
  triggeredByName: users.name,
  locationsFound: scanLogs.locationsFound,
  locationsNew: scanLogs.locationsNew,
  locationsUpdated: scanLogs.locationsUpdated,
  locationsDeleted: scanLogs.locationsDeleted,
  errorMessage: scanLogs.errorMessage,
  startedAt: scanLogs.startedAt,
  finishedAt: scanLogs.finishedAt,
}

export type ScanLogSummary = {
  id: string
  status: string
  trigger: string | null
  triggeredBy: string | null
  triggeredByName: string | null
  locationsFound: number
  locationsNew: number
  locationsUpdated: number
  locationsDeleted: number
  errorMessage: string | null
  startedAt: Date
  finishedAt: Date | null
}

export type ScanLogCursor = {
  startedAt: Date
  id: string
}

export type ListScanLogsParams = {
  organizationId: string
  integrationId: string
  limit: number
  cursor?: ScanLogCursor | null
}

export type ListScanLogsResult = {
  items: ScanLogSummary[]
  nextCursor: ScanLogCursor | null
}

/**
 * インテグレーションのスキャン履歴を新しい順に返す（entries は含まない）。
 */
export async function listScanLogs(params: ListScanLogsParams): Promise<ListScanLogsResult> {
  const { organizationId, integrationId, limit, cursor } = params

  const conditions = [
    eq(scanLogs.organizationId, organizationId),
    eq(scanLogs.integrationId, integrationId),
  ]
  if (cursor) {
    // キーセットページネーション。OR を使わず行値比較で表現する
    // （.claude/rules/sql-no-or-clause.md。行値比較は複合インデックスも利用できる）
    conditions.push(
      sql`(${scanLogs.startedAt}, ${scanLogs.id}) < (${cursor.startedAt}, ${cursor.id})`,
    )
  }

  const rows = await db
    .select(summaryFields)
    .from(scanLogs)
    .leftJoin(users, eq(scanLogs.triggeredBy, users.id))
    .where(and(...conditions))
    .orderBy(desc(scanLogs.startedAt), desc(scanLogs.id))
    .limit(limit + 1)

  const items = rows.slice(0, limit)
  const last = items[items.length - 1]
  const nextCursor = rows.length > limit && last
    ? { startedAt: last.startedAt, id: last.id }
    : null

  return { items, nextCursor }
}

export type ScanLogEntryRecord = {
  sequence: number
  level: string
  message: string
  context: unknown
  createdAt: Date
}

export type ScanLogDetail = ScanLogSummary & {
  entries: ScanLogEntryRecord[]
}

export type GetScanLogDetailParams = {
  organizationId: string
  integrationId: string
  scanLogId: string
}

/**
 * スキャン 1 実行の詳細（entries 含む）を返す。存在しない・他組織の場合は null。
 */
export async function getScanLogDetail(params: GetScanLogDetailParams): Promise<ScanLogDetail | null> {
  const { organizationId, integrationId, scanLogId } = params

  const [row] = await db
    .select(summaryFields)
    .from(scanLogs)
    .leftJoin(users, eq(scanLogs.triggeredBy, users.id))
    .where(
      and(
        eq(scanLogs.id, scanLogId),
        eq(scanLogs.organizationId, organizationId),
        eq(scanLogs.integrationId, integrationId),
      ),
    )
    .limit(1)

  if (!row) return null

  const entries = await db
    .select({
      sequence: scanLogEntries.sequence,
      level: scanLogEntries.level,
      message: scanLogEntries.message,
      context: scanLogEntries.context,
      createdAt: scanLogEntries.createdAt,
    })
    .from(scanLogEntries)
    .where(
      and(
        eq(scanLogEntries.scanLogId, scanLogId),
        eq(scanLogEntries.organizationId, organizationId),
      ),
    )
    .orderBy(scanLogEntries.sequence)

  return { ...row, entries }
}

type DbExecutor = { insert: typeof db.insert }

export type InsertScanLogEntriesParams = {
  scanLogId: string
  organizationId: string
  entries: ScanLogEntryInput[]
}

/**
 * entries を一括 INSERT する。scan_logs の完了 UPDATE と同一トランザクションで
 * 呼べるよう tx を受け取る。
 */
export async function insertScanLogEntries(
  params: InsertScanLogEntriesParams,
  tx?: DbExecutor,
): Promise<void> {
  const { scanLogId, organizationId, entries } = params
  if (entries.length === 0) return

  const executor = tx ?? db
  await executor.insert(scanLogEntries).values(
    entries.map((entry) => ({
      id: createId(),
      organizationId,
      scanLogId,
      sequence: entry.sequence,
      level: entry.level,
      message: entry.message.slice(0, 2000),
      context: entry.context ?? null,
    })),
  )
}

export type RecoverStaleRunningScanLogsParams = {
  organizationId: string
  integrationId: string
  now?: Date
}

/**
 * running のまま放置された行（プロセス異常終了）を interrupted に回収する。
 * runScan() の開始時に呼ぶ。
 */
export async function recoverStaleRunningScanLogs(
  params: RecoverStaleRunningScanLogsParams,
): Promise<number> {
  const { organizationId, integrationId } = params
  const now = params.now ?? new Date()
  const threshold = new Date(now.getTime() - SCAN_LOG_RUNNING_TIMEOUT_MS)

  const recovered = await db
    .update(scanLogs)
    .set({ status: 'interrupted' })
    .where(
      and(
        eq(scanLogs.organizationId, organizationId),
        eq(scanLogs.integrationId, integrationId),
        eq(scanLogs.status, 'running'),
        lt(scanLogs.startedAt, threshold),
      ),
    )
    .returning({ id: scanLogs.id })

  return recovered.length
}

export type CleanupOldScanLogsParams = {
  organizationId: string
  integrationId: string
  now?: Date
}

/**
 * 保持期間（90 日）を超えた scan_logs を削除する。entries は FK の
 * ON DELETE CASCADE で追随するため 1 クエリで完結する。
 * スキャン完了処理の後に呼び、失敗してもスキャン結果の記録には影響させないこと。
 */
export async function cleanupOldScanLogs(params: CleanupOldScanLogsParams): Promise<number> {
  const { organizationId, integrationId } = params
  const now = params.now ?? new Date()
  const threshold = new Date(now.getTime() - SCAN_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000)

  const deleted = await db
    .delete(scanLogs)
    .where(
      and(
        eq(scanLogs.organizationId, organizationId),
        eq(scanLogs.integrationId, integrationId),
        lt(scanLogs.startedAt, threshold),
      ),
    )
    .returning({ id: scanLogs.id })

  return deleted.length
}
