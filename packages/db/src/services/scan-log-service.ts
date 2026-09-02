import { createId } from '@paralleldrive/cuid2'
import { and, desc, eq, gt, inArray, lt, ne, sql } from 'drizzle-orm'
import {
  SCAN_LOG_MESSAGE_MAX_LENGTH,
  SCAN_LOG_RUNNING_TIMEOUT_MS,
} from '@seiton/shared'
import type { ScanLogEntryLevel, ScanLogTrigger, ScanSummaryItem } from '@seiton/shared'
import { db } from '../index'
import { scanLogs } from '../schema/scan-logs'
import { scanLogEntries } from '../schema/scan-log-entries'
import { users } from '../schema/users'
import { integrations } from '../schema/integrations'

/**
 * スキャン実行ログ（scan_logs / scan_log_entries）のサービス層。
 * 仕様は docs/spec-scan-logs.md を参照。
 * ステータスの型・表示解決・タイムアウト定数は @seiton/shared に集約されている。
 *
 * 書き込み系（entries の一括 INSERT・running の回収・保持期間の掃除）は
 * scanner の runScan() から、読み取り系は web の API から利用する。
 * キュー投入系（queued 行の作成・進行中チェック）はスキャンの非同期実行
 * （docs/spec-scan-async-execution.md）で packages/queue から利用する。
 */

export type { ScanLogStatus, ScanLogTrigger, ScanLogEntryLevel } from '@seiton/shared'
export { SCAN_LOG_RUNNING_TIMEOUT_MS } from '@seiton/shared'

/** 履歴の保持期間。超過分はスキャン実行を契機に削除する（ユーザー向けドキュメントにも明記） */
export const SCAN_LOG_RETENTION_DAYS = 90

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
  summary: scanLogs.summary,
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
  summary: ScanSummaryItem[] | null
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

  // サマリと entries は互いに依存しないため並行に取得する
  const [rows, entries] = await Promise.all([
    db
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
      .limit(1),
    db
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
      .orderBy(scanLogEntries.sequence),
  ])

  const row = rows[0]
  if (!row) return null

  return { ...row, entries }
}

export type LatestScanLog = {
  integrationId: string
  status: string
  startedAt: Date
}

/**
 * 各インテグレーションの最新スキャンを 1 クエリでまとめて返す
 * （インテグレーション一覧のカード表示用。N+1 を避ける）。
 */
export async function getLatestScanLogs(
  organizationId: string,
  integrationIds: string[],
): Promise<Map<string, LatestScanLog>> {
  if (integrationIds.length === 0) return new Map()

  const rows = await db
    .selectDistinctOn([scanLogs.integrationId], {
      integrationId: scanLogs.integrationId,
      status: scanLogs.status,
      startedAt: scanLogs.startedAt,
    })
    .from(scanLogs)
    .where(
      and(
        eq(scanLogs.organizationId, organizationId),
        inArray(scanLogs.integrationId, integrationIds),
      ),
    )
    .orderBy(scanLogs.integrationId, desc(scanLogs.startedAt), desc(scanLogs.id))

  const result = new Map<string, LatestScanLog>()
  for (const row of rows) {
    if (row.integrationId) {
      result.set(row.integrationId, { ...row, integrationId: row.integrationId })
    }
  }
  return result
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
      message: entry.message.slice(0, SCAN_LOG_MESSAGE_MAX_LENGTH),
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

// ---------------------------------------------------------------------------
// スキャンの非同期実行（ジョブキュー）向け（docs/spec-scan-async-execution.md）
// ---------------------------------------------------------------------------

export type DbTransaction = Parameters<Parameters<(typeof db)['transaction']>[0]>[0]

export type ActiveScanLog = {
  id: string
  status: string
  createdAt: Date
}

/**
 * 指定インテグレーションの「進行中」とみなせるスキャンログを返す。
 *
 * worker のクラッシュ等で `queued` / `running` のまま残留したログが
 * スキャン実行を恒久的にブロックしないよう、activeWindowMinutes より
 * 古いログは進行中とみなさない（running は recoverStaleRunningScanLogs でも
 * interrupted に回収されるが、queued はこのウィンドウだけが安全弁になる）。
 */
export async function findActiveScanLog(
  integrationId: string,
  organizationId: string,
  activeWindowMinutes: number,
): Promise<ActiveScanLog | undefined> {
  const threshold = new Date(Date.now() - activeWindowMinutes * 60 * 1000)
  const rows = await db
    .select({ id: scanLogs.id, status: scanLogs.status, createdAt: scanLogs.createdAt })
    .from(scanLogs)
    .where(
      and(
        eq(scanLogs.integrationId, integrationId),
        eq(scanLogs.organizationId, organizationId),
        inArray(scanLogs.status, ['queued', 'running']),
        gt(scanLogs.createdAt, threshold),
      ),
    )
    .limit(1)
  return rows[0]
}

export type CreateQueuedScanLogParams = {
  id: string
  integrationId: string
  organizationId: string
  trigger: ScanLogTrigger
  /** 手動実行したユーザー ID。scheduled 実行は null */
  triggeredBy?: string | null
}

/**
 * `queued` 状態のスキャンログを作成する。
 *
 * ジョブ投入と同一トランザクションで呼び出すこと（キューだけ入って
 * ログがない・ログだけあってキューにない、という不整合を防ぐため）。
 * startedAt は worker がスキャン開始時に実際の開始時刻で上書きする。
 */
export async function createQueuedScanLogInTx(
  tx: DbTransaction,
  params: CreateQueuedScanLogParams,
): Promise<void> {
  await tx.insert(scanLogs).values({
    id: params.id,
    organizationId: params.organizationId,
    integrationId: params.integrationId,
    status: 'queued',
    trigger: params.trigger,
    triggeredBy: params.triggeredBy ?? null,
    startedAt: new Date(),
  })
}

/**
 * スキャンログを `failed` に更新する。ジョブの投入失敗や、リトライ上限
 * 到達後もログが `queued` / `running` のまま残った場合の後始末に使う。
 */
export async function markScanLogFailed(scanLogId: string, errorMessage: string): Promise<void> {
  await db
    .update(scanLogs)
    .set({
      status: 'failed',
      errorMessage: errorMessage.slice(0, SCAN_LOG_MESSAGE_MAX_LENGTH),
      finishedAt: new Date(),
    })
    .where(eq(scanLogs.id, scanLogId))
}

export type ScanTarget = {
  integrationId: string
  organizationId: string
}

/**
 * 定期スキャンの対象（全組織の全インテグレーション）を列挙する。
 *
 * NOTE: 定期実行バッチ（システムコンテキスト）専用のクロステナントクエリ。
 * ユーザー起点の処理からは呼び出さないこと。
 */
export async function listScanTargets(): Promise<ScanTarget[]> {
  // 切断済み（disconnected）は行が残るが定期スキャンの対象にしない
  const rows = await db
    .select({ integrationId: integrations.id, organizationId: integrations.organizationId })
    .from(integrations)
    .where(ne(integrations.status, 'disconnected'))
  return rows
}
