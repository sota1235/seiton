'use client'

import { Clock } from 'lucide-react'
import {
  auditActionLabel,
  auditActorLabel,
  auditChanges,
  type AuditLogEntry,
} from '@/lib/audit-log-format'
import { formatDateTime } from '@/lib/utils'

export type { AuditLogEntry }

export type AuditHistorySectionProps = {
  logs: AuditLogEntry[]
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
          {logs.map((log) => {
            const changes = auditChanges(log)
            return (
              <div
                key={log.id}
                data-testid="audit-log-row"
                className="flex items-start gap-3 p-3 border rounded-md bg-gray-50"
              >
                <Clock className="w-4 h-4 text-gray-400 mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-sm">
                    <span className="font-medium text-gray-900">{auditActionLabel(log)}</span>
                    <span className="text-xs text-gray-500">{auditActorLabel(log)}</span>
                  </div>
                  {changes.length > 0 && (
                    <div className="mt-1 text-xs text-gray-500">
                      {changes.map((change) => (
                        <span key={change.label} className="mr-3 break-words">
                          {change.label}: <span className="text-gray-700">{change.value}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="text-xs text-gray-400 mt-1">{formatDateTime(log.createdAt)}</div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
