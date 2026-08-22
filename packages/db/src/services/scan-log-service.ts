import { and, eq, gt, inArray } from 'drizzle-orm'
import { db } from '../index'
import { scanLogs } from '../schema/scan-logs'
import { integrations } from '../schema/integrations'

/**
 * スキャンログ（scan_logs）のサービス層。
 *
 * スキャンの非同期実行化（docs/spec-scan-async-execution.md）に伴い、
 * scan_logs はジョブ投入時に `queued` で作成され、worker が
 * `running` → `success` / `failed` へ遷移させるライフサイクルを持つ。
 */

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
 * 古いログは進行中とみなさない（ジョブ側も expire しているため）。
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
      // DB カラム上限（2000）を超えないよう切り詰める
      errorMessage: errorMessage.slice(0, 2000),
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
  const rows = await db
    .select({ integrationId: integrations.id, organizationId: integrations.organizationId })
    .from(integrations)
  return rows
}
