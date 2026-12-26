'use client'

import { AUDIT_ACTIONS } from '@seiton/db/constants'
import { Clock } from 'lucide-react'

export type AuditLogEntry = {
  id: string
  actorType: string
  actorId: string | null
  /** actorType が api_token のときのトークン名（CLI 経由の操作） */
  apiTokenName?: string | null
  action: string
  resourceType: string
  resourceId: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  createdAt: string
}

export type AuditHistorySectionProps = {
  logs: AuditLogEntry[]
}

const ACTION_LABELS: Record<string, string> = {
  [AUDIT_ACTIONS.CREDENTIAL_CREATE]: 'Credential を作成',
  [AUDIT_ACTIONS.ENRICHMENT_CREATE]: 'Credential を登録',
  [AUDIT_ACTIONS.CREDENTIAL_UPDATE]: 'Credential を更新',
  [AUDIT_ACTIONS.CREDENTIAL_REVOKE]: 'Credential を無効化', // 旧アクションの表示（過去ログ用）
  [AUDIT_ACTIONS.CREDENTIAL_ARCHIVE]: 'Credential をアーカイブ',
  [AUDIT_ACTIONS.CREDENTIAL_RESTORE]: 'Credential を復元',
  // CREDENTIAL_PLANNED_ACTION_UPDATE は after の内容で resolveActionLabel が出し分ける
  [AUDIT_ACTIONS.NHI_LINK_CREATE]: 'Location を紐付け',
  [AUDIT_ACTIONS.NHI_LINK_DELETE]: 'Location の紐付けを解除',
  [AUDIT_ACTIONS.LOCATION_CREATE]: 'Location を作成',
  [AUDIT_ACTIONS.LOCATION_UPDATE]: 'Location を更新',
  [AUDIT_ACTIONS.LOCATION_DELETE]: 'Location をアーカイブ',
  [AUDIT_ACTIONS.LOCATION_RESTORE]: 'Location を復元',
  [AUDIT_ACTIONS.RISK_DETECT]: 'リスクを検出',
  [AUDIT_ACTIONS.RISK_RESOLVE]: 'リスクを解決',
}

/**
 * アクションの表示ラベルを解決する。廃止予定の変更は同一アクションで
 * 設定・取り消しの両方を記録しているため、after の内容で文言を出し分ける
 */
function resolveActionLabel(log: AuditLogEntry): string {
  if (log.action === AUDIT_ACTIONS.CREDENTIAL_PLANNED_ACTION_UPDATE) {
    if (log.after?.['plannedAction'] !== 'revoke') return '廃止予定から元に戻した'
    // 宣言済みのまま再設定された場合はメモの変更
    return log.before?.['plannedAction'] === 'revoke' ? '廃止予定のメモを変更した' : '廃止予定に変更した'
  }
  return ACTION_LABELS[log.action] ?? log.action
}

const ACTOR_TYPE_LABELS: Record<string, string> = {
  user: 'ユーザー',
  api_token: 'CLI',
  system: 'システム',
  slack_user: 'Slack ユーザー',
}

/** API トークン経由の操作は、どのトークンによるものかを併記する */
function resolveActorLabel(log: AuditLogEntry): string {
  const label = ACTOR_TYPE_LABELS[log.actorType] ?? log.actorType
  return log.apiTokenName ? `${label}（${log.apiTokenName}）` : label
}

function formatDateTime(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function AuditHistorySection({ logs }: AuditHistorySectionProps) {
  return (
    <section className="border rounded-lg p-5 bg-white">
      <h3 className="text-sm font-semibold text-gray-900 mb-4">
        変更履歴
        {logs.length > 0 && (
          <span className="ml-1.5 text-xs text-gray-400 font-normal">({logs.length})</span>
        )}
      </h3>
      {logs.length === 0 ? (
        <p className="text-sm text-gray-500">変更履歴はありません。</p>
      ) : (
        <div className="space-y-3">
          {logs.map((log) => (
            <div key={log.id} className="flex items-start gap-3 p-3 border rounded-md bg-gray-50">
              <Clock className="w-4 h-4 text-gray-400 mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-medium text-gray-900">
                    {resolveActionLabel(log)}
                  </span>
                  <span className="text-xs text-gray-400">
                    {resolveActorLabel(log)}
                  </span>
                </div>
                {log.after && Object.keys(log.after).length > 0 && (
                  <div className="mt-1 text-xs text-gray-500">
                    {Object.entries(log.after).map(([key, value]) => (
                      <span key={key} className="mr-3">
                        {key}: <span className="text-gray-700">{String(value)}</span>
                      </span>
                    ))}
                  </div>
                )}
                <div className="text-xs text-gray-400 mt-1">{formatDateTime(log.createdAt)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
