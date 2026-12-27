'use client'

import { Clock } from 'lucide-react'
import { Section } from '@/components/ui/section'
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
    <Section
      title={
        <>
          変更履歴
          {logs.length > 0 && (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">({logs.length})</span>
          )}
        </>
      }
    >
      {logs.length === 0 ? (
        <p className="text-sm text-muted-foreground">変更履歴はありません。</p>
      ) : (
        <div className="divide-y">
          {logs.map((log) => {
            const changes = auditChanges(log)
            return (
              <div
                key={log.id}
                data-testid="audit-log-row"
                className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"
              >
                <Clock className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-sm">
                    <span className="font-medium">{auditActionLabel(log)}</span>
                    <span className="text-xs text-muted-foreground">{auditActorLabel(log)}</span>
                  </div>
                  {changes.length > 0 && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {changes.map((change) => (
                        <span key={change.label} className="mr-3 break-words">
                          {change.label}: <span className="text-foreground">{change.value}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="text-xs text-muted-foreground mt-1">{formatDateTime(log.createdAt)}</div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Section>
  )
}
