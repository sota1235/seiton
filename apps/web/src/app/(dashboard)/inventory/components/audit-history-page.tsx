'use client'

import { useEffect, useState, useCallback } from 'react'
import NextLink from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import type { Pagination as PaginationInfo } from '@/lib/pagination'
import { Page, PageHeader } from '@/components/ui/page'
import { Pagination } from '@/components/ui/pagination'
import { AuditLogList } from './audit-history-section'
import type { AuditLogEntry } from './audit-history-section'

export type AuditHistoryPageProps = {
  /** 変更履歴 API のパス（例: /api/inventory/credentials/xxx/history） */
  apiPath: string
  /** 詳細画面へ戻るリンク */
  backHref: string
  backLabel: string
  /** 複数の接続の履歴を並べるとき、どの接続のものかを行に出す */
  showIntegration?: boolean
}

/** 「変更履歴」ページ本体（ページ送り付き） */
export function AuditHistoryPage({ apiPath, backHref, backLabel, showIntegration }: AuditHistoryPageProps) {
  return (
    <Page>
      <NextLink
        href={backHref}
        className="mb-4 inline-flex items-center gap-1 text-sm text-link underline underline-offset-2 hover:text-foreground"
      >
        <ArrowLeft className="w-4 h-4" />
        {backLabel}
      </NextLink>

      <PageHeader title="変更履歴" />

      <AuditHistoryList apiPath={apiPath} showIntegration={showIntegration} />
    </Page>
  )
}

/** 変更履歴の一覧（取得とページ送り付き）。見出しのある画面やタブの中に置く */
export function AuditHistoryList({
  apiPath,
  showIntegration,
}: Pick<AuditHistoryPageProps, 'apiPath' | 'showIntegration'>) {
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [logs, setLogs] = useState<AuditLogEntry[]>([])
  const [pagination, setPagination] = useState<PaginationInfo | null>(null)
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

  if (loading) return <LoadingIndicator />
  if (loadFailed) return <LoadError onRetry={() => fetchHistory(currentPage)} />
  return (
    <>
      <div className="rounded-lg border bg-background p-5">
        <AuditLogList logs={logs} showIntegration={showIntegration} />
      </div>

      {pagination && (
        <Pagination
          page={currentPage}
          totalPages={pagination.totalPages}
          totalCount={pagination.totalCount}
          onChange={fetchHistory}
        />
      )}
    </>
  )
}
