import type { DbTransaction } from '@seiton/db'

/**
 * スキャンジョブキューの型定義。
 *
 * 本パッケージの外に pg-boss の型・API を漏らさないこと
 * （docs/spec-scan-async-execution.md §2.3 の脱却規律）。
 * インターフェースはキューの汎用語彙ではなく、本製品がキューに
 * 求める操作（ドメインの語彙）だけを狭く定義する。
 */

export type ScanTrigger = 'manual' | 'scheduled'

/** scan キューのジョブペイロード。状態は持たせず ID のみ運ぶ */
export type ScanJobData = {
  scanLogId: string
  integrationId: string
  organizationId: string
  trigger: ScanTrigger
}

export type EnqueueScanResult = {
  /** false = 同一インテグレーションのジョブが既にキュー待ちのため投入しなかった */
  enqueued: boolean
}

/** ジョブ投入側（web / スケジューラ）が使うインターフェース */
export interface ScanQueue {
  /**
   * スキャンジョブを投入する。
   * tx を渡すと scan_logs への書き込みと同一トランザクションで投入される。
   */
  enqueueScan(data: ScanJobData, options?: { tx?: DbTransaction }): Promise<EnqueueScanResult>
}

/** ジョブ処理側（scanner worker）が使うインターフェース */
export interface ScanWorker {
  start(): Promise<void>
  stop(): Promise<void>
  /** scan キューの購読を開始する */
  onScanJob(handler: (data: ScanJobData) => Promise<void>): Promise<void>
  /** 定期スキャンの発火（scan-schedule キュー）の購読を開始する */
  onScheduledScanTick(handler: () => Promise<void>): Promise<void>
  /** 日次スキャンのスケジュールを登録する（冪等） */
  registerDailyScanSchedule(): Promise<void>
}

/** scan キュー名 */
export const SCAN_QUEUE = 'scan'
/** 定期スキャン発火用キュー名 */
export const SCAN_SCHEDULE_QUEUE = 'scan-schedule'

/** スキャンジョブの実行タイムアウト（秒）。超えるとリトライ対象になる */
export const SCAN_JOB_EXPIRE_SECONDS = 30 * 60
/** スキャンジョブのリトライ回数（初回実行を除く） */
export const SCAN_JOB_RETRY_LIMIT = 2
/** 1 worker が同時に処理するスキャンジョブ数（外部 API のレート制限が実質の上限） */
export const SCAN_JOB_BATCH_SIZE = 3

/**
 * scan_logs の queued / running を「進行中」とみなす経過時間の上限（分）。
 * expire × (リトライ + 1) + バックオフ・余裕分。これより古い残留ログは
 * ジョブ側も終息しているため、新しいスキャンの投入をブロックしない。
 */
export const SCAN_ACTIVE_WINDOW_MINUTES =
  (SCAN_JOB_EXPIRE_SECONDS * (SCAN_JOB_RETRY_LIMIT + 1)) / 60 + 10

/** 定期スキャンのスケジュール（cron 式・タイムゾーン） */
export const DAILY_SCAN_CRON = '0 2 * * *'
export const DAILY_SCAN_TIMEZONE = 'Asia/Tokyo'
