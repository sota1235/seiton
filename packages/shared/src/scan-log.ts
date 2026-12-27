/**
 * スキャン実行ログ（scan_logs / scan_log_entries）のステータスモデル。
 * scanner（記録側）と web（表示側）で共有する。仕様は docs/specs/spec-scan-logs.md を参照。
 */

export type ScanLogStatus = 'queued' | 'running' | 'success' | 'partial' | 'failed' | 'interrupted'
export type ScanLogTrigger = 'manual' | 'scheduled'
export type ScanLogEntryLevel = 'info' | 'warn' | 'error'

/** これより古い running は異常終了とみなし interrupted として扱う（回収・表示の両方で使用） */
export const SCAN_LOG_RUNNING_TIMEOUT_MS = 60 * 60 * 1000

/**
 * scan_logs.error_message / scan_log_entries.message / integrations.last_error の
 * カラム上限（varchar(2000)）。書き込み前の切り詰めに使う
 */
export const SCAN_LOG_MESSAGE_MAX_LENGTH = 2000

/**
 * スキャン結果のリソース種別ごとの内訳（scan_logs.summary jsonb）。
 * 配列の順序どおりに UI へ表示する。数値が undefined の列は「対象外」（- 表示）
 */
export type ScanSummaryItem = {
  /** リソース種別キー。表示名は SCAN_SUMMARY_RESOURCE_LABELS で解決する */
  resource: string
  /** 検出件数 */
  found: number
  /** Location 新規作成件数 */
  created?: number
  /** Location 更新件数 */
  updated?: number
  /** Location 削除（soft-delete）件数 */
  deleted?: number
  /** Credential 新規作成件数 */
  credentialsCreated?: number
  /** Credential 更新件数（最終使用日時の反映等） */
  credentialsUpdated?: number
}

export const SCAN_SUMMARY_RESOURCE_LABELS: Record<string, string> = {
  github_secrets: 'GitHub Secrets',
  github_deploy_keys: 'Deploy Key',
  gcp_secrets: 'Secret Manager シークレット',
  gcp_service_account_keys: 'サービスアカウントキー',
  gcp_api_keys: 'API キー',
  aws_secrets: 'Secrets Manager シークレット',
  aws_access_keys: 'IAM アクセスキー',
  cloudflare_workers_secrets: 'Workers シークレット',
  cloudflare_account_api_tokens: 'Account API Token',
  onepassword_vault_items: 'Vault アイテム',
  anthropic_api_keys: 'API キー',
  openai_project_api_keys: 'プロジェクトの API キー',
  openai_admin_api_keys: 'Admin API Key',
  devin_secrets: 'Secrets',
  devin_service_user_api_keys: 'Service User API Key',
}

export const SCAN_LOG_STATUS_LABELS: Record<ScanLogStatus, string> = {
  success: '成功',
  partial: '一部失敗',
  failed: '失敗',
  queued: '待機中',
  running: '実行中',
  interrupted: '中断',
}

/**
 * 表示用のステータスを解決する。DB 上は queued / running のままでも、開始から
 * SCAN_LOG_RUNNING_TIMEOUT_MS を超えていれば異常終了とみなし「中断」として
 * 表示する（DB の回収処理が走るのは次回スキャン開始時のため。queued は
 * ジョブキュー側のリトライも終息している時間）。
 */
export function resolveScanLogDisplayStatus(
  status: string,
  startedAt: string | Date,
  now: number = Date.now(),
): ScanLogStatus {
  if (status === 'queued' || status === 'running') {
    const elapsed = now - new Date(startedAt).getTime()
    return elapsed > SCAN_LOG_RUNNING_TIMEOUT_MS ? 'interrupted' : status
  }
  if (status === 'success' || status === 'partial' || status === 'failed' || status === 'interrupted') {
    return status
  }
  // 未知のステータスは失敗扱いで表示する（成功に見せない）
  return 'failed'
}
