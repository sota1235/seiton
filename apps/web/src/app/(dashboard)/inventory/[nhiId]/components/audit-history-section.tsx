'use client'

import { Clock } from 'lucide-react'

export type AuditLogEntry = {
  id: string
  actorType: string
  actorId: string | null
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
  'enrichment.create': 'Substance を登録',
  'substance.update': 'Substance を更新',
  'nhi_link.create': 'Location を紐付け',
  'risk.detect': 'リスクを検出',
  'risk.resolve': 'リスクを解決',
}

const ACTOR_TYPE_LABELS: Record<string, string> = {
  user: 'ユーザー',
  system: 'システム',
  slack_user: 'Slack ユーザー',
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
                    {ACTION_LABELS[log.action] ?? log.action}
                  </span>
                  <span className="text-xs text-gray-400">
                    {ACTOR_TYPE_LABELS[log.actorType] ?? log.actorType}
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
