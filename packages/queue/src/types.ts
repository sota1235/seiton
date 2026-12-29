import type { DbTransaction } from '@seiton/db'

/**
 * スキャンジョブキューの型定義。
 *
 * 本パッケージの外に pg-boss の型・API を漏らさないこと
 * （docs/specs/spec-scan-async-execution.md §2.3 の脱却規律）。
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

/** ドレイン（呼び出し駆動での scan キュー処理）の結果 */
export type DrainResult = {
  /** 正常完了したジョブ数 */
  processed: number
  /** 失敗（リトライ対象）にしたジョブ数。時間上限で打ち切ったジョブも含む */
  failed: number
  /**
   * failed のうち、時間上限（jobTimeoutMillis）で打ち切ったジョブ数。
   * 1 以上のとき、打ち切ったハンドラの処理がプロセス内に残っていることがある
   * （Promise は止められない）。scanner はこれを見てプロセスを再起動する
   */
  timedOut: number
  /** true = キューが空になった / false = maxMillis 到達、またはジョブの時間上限超過で打ち切り */
  drained: boolean
}

/** ジョブ処理（ハンドラ）に渡す実行コンテキスト */
export type ScanJobContext = {
  /**
   * ジョブの時間上限を超えると abort される（reason は ScanJobTimeoutError）。
   * ハンドラは abort を受けたら処理を打ち切り、失敗として reject すること
   */
  signal: AbortSignal
}

/** ジョブ 1 件の処理 */
export type ScanJobHandler = (data: ScanJobData, context: ScanJobContext) => Promise<void>

export type DrainOptions = {
  /**
   * ドレイン全体の経過時間の上限（Cloud Run のリクエストタイムアウト対策）。
   * 到達した場合は未処理を残したまま drained=false で返し、次のトリガーで継続する。
   * 判定は処理の切れ目（次のジョブを取得する前）で行い、実行中のジョブは打ち切らない
   */
  maxMillis?: number
  /**
   * ジョブ 1 件の完了を待つ上限。省略時は SCAN_JOB_TIMEOUT_SECONDS。
   * 超えたジョブは失敗（リトライ対象）にし、以降のジョブは取得せず drained=false で返す
   */
  jobTimeoutMillis?: number
}

/**
 * ジョブ処理側（scanner worker）が使うインターフェース。
 *
 * min=0 の Cloud Run では常駐購読（pg-boss の work）が維持できないため、
 * HTTP トリガー（Cloud Scheduler のハートビート）から呼ばれるたびに
 * scan キューを空になるまで処理する「呼び出し駆動ドレイン」を採る
 * （docs/specs/spec-scan-async-execution.md）。
 */
export interface ScanWorker {
  start(): Promise<void>
  stop(): Promise<void>
  /**
   * scan キューを空になるまで処理する。
   *
   * 応答しないジョブが 1 件あってもドレインが終わらなくなることがないよう、
   * ジョブごとに時間上限（options.jobTimeoutMillis）を設ける
   */
  drainScanQueue(handler: ScanJobHandler, options?: DrainOptions): Promise<DrainResult>
}

/** scan キュー名 */
export const SCAN_QUEUE = 'scan'

/**
 * キュー側のスキャンジョブの expire（秒）。実行中のままこれを超えたジョブはキューが
 * 失敗（リトライ対象）にする。scanner が落ちてジョブが放置された場合の保険
 */
export const SCAN_JOB_EXPIRE_SECONDS = 30 * 60
/**
 * scanner がジョブ 1 件の完了を待つ上限（秒）。超えたら scanner 自身がジョブを失敗
 * （リトライ対象）にする。キュー側の expire が先に発火すると同じジョブを二重に
 * 失敗させてリトライ回数を余分に消費するため、expire より短くする
 */
export const SCAN_JOB_TIMEOUT_SECONDS = SCAN_JOB_EXPIRE_SECONDS - 5 * 60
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
