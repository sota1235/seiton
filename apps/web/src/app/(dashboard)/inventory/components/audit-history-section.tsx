'use client'

import NextLink from 'next/link'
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

/** 変更履歴の行。枠は付けないので、Section などの中に置く */
export function AuditLogList({ logs, showIntegration }: { logs: AuditLogEntry[]; showIntegration?: boolean }) {
  if (logs.length === 0) {
    return <p className="text-sm text-muted-foreground">変更履歴はありません。</p>
  }
  return (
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
              {showIntegration && log.integration && (
                <div className="text-sm [overflow-wrap:anywhere]">
                  {log.integration.exists ? (
                    <NextLink href={`/integrations/${log.integration.id}`} className="text-link underline underline-offset-2 hover:text-foreground">
                      {log.integration.name}
                    </NextLink>
                  ) : (
                    (log.integration.name ?? '（削除済み）')
                  )}
                </div>
              )}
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
  )
}

export type AuditHistorySectionProps = {
  logs: AuditLogEntry[]
  /** すべての変更履歴のページ。直近の数件だけを出しているときに渡す */
  moreHref?: string
}

export function AuditHistorySection({ logs, moreHref }: AuditHistorySectionProps) {
  return (
    <Section title="変更履歴">
      <AuditLogList logs={logs} />
      {moreHref && (
        <NextLink href={moreHref} className="mt-4 inline-block text-sm text-link underline underline-offset-2 hover:text-foreground">
          すべての変更履歴を見る
        </NextLink>
      )}
    </Section>
  )
}
