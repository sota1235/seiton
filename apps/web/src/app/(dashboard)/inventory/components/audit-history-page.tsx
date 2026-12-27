'use client'

import { useEffect, useState, useCallback } from 'react'
import NextLink from 'next/link'
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import type { Pagination } from '@/lib/pagination'
import { Button } from '@/components/ui/button'
import { Page, PageHeader } from '@/components/ui/page'
import { AuditLogList } from './audit-history-section'
import type { AuditLogEntry } from './audit-history-section'

export type AuditHistoryPageProps = {
  /** 変更履歴 API のパス（例: /api/inventory/credentials/xxx/history） */
  apiPath: string
  /** 詳細画面へ戻るリンク */
  backHref: string
  backLabel: string
}

/** Credential / Location の「変更履歴」ページ本体（ページ送り付き） */
export function AuditHistoryPage({ apiPath, backHref, backLabel }: AuditHistoryPageProps) {
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [logs, setLogs] = useState<AuditLogEntry[]>([])
  const [pagination, setPagination] = useState<Pagination | null>(null)
  const [currentPage, setCurrentPage] = useState(1)

  const fetchHistory = useCallback(async (page: number) => {
    setLoading(true)
    setLoadFailed(false)
    setCurrentPage(page)
    try {
      const res = await fetch(`${apiPath}?page=${page}&limit=20`)
      if (!res.ok) throw new Error('Failed to fetch history')
      const data = await res.json()
      setLogs(data.logs)
      setPagination(data.pagination)
    } catch (err) {
      console.error(err)
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [apiPath])

  useEffect(() => {
    fetchHistory(1)
  }, [fetchHistory])

  return (
    <Page>
      <NextLink
        href={backHref}
        className="mb-4 inline-flex items-center gap-1 text-sm text-link hover:underline"
      >
        <ArrowLeft className="w-4 h-4" />
        {backLabel}
      </NextLink>

      <PageHeader title="変更履歴" />

      {loading ? (
        <LoadingIndicator />
      ) : loadFailed ? (
        <LoadError onRetry={() => fetchHistory(currentPage)} />
      ) : (
        <>
          <div className="rounded-lg border bg-background p-5">
            <AuditLogList logs={logs} />
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-center gap-4 mt-6">
              <Button icon={<ChevronLeft />} onClick={() => fetchHistory(currentPage - 1)} disabled={currentPage <= 1}>
                前へ
              </Button>
              <span className="text-sm text-muted-foreground">
                {currentPage} / {pagination.totalPages} ページ（全 {pagination.totalCount} 件）
              </span>
              <Button onClick={() => fetchHistory(currentPage + 1)} disabled={currentPage >= pagination.totalPages}>
                次へ
                <ChevronRight />
              </Button>
            </div>
          )}
        </>
      )}
    </Page>
  )
}
