'use client'

import { useEffect, useState, useCallback } from 'react'
import NextLink from 'next/link'
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import type { Pagination } from '@/lib/pagination'
import { AuditHistorySection } from './audit-history-section'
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
    <div className="p-4 sm:p-8 max-w-4xl">
      <NextLink
        href={backHref}
        className="text-sm text-blue-600 hover:underline flex items-center gap-1 mb-4"
      >
        <ArrowLeft className="w-4 h-4" />
        {backLabel}
      </NextLink>

      <h2 className="text-xl font-bold mb-6">変更履歴</h2>

      {loading ? (
        <LoadingIndicator />
      ) : loadFailed ? (
        <LoadError onRetry={() => fetchHistory(currentPage)} />
      ) : (
        <>
          <AuditHistorySection logs={logs} />

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-center gap-4 mt-6">
              <button
                onClick={() => fetchHistory(currentPage - 1)}
                disabled={currentPage <= 1}
                className="flex items-center gap-1 text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4" />
                前へ
              </button>
              <span className="text-sm text-gray-500">
                {currentPage} / {pagination.totalPages} ページ
                <span className="ml-2 text-xs text-gray-400">
                  （全 {pagination.totalCount} 件）
                </span>
              </span>
              <button
                onClick={() => fetchHistory(currentPage + 1)}
                disabled={currentPage >= pagination.totalPages}
                className="flex items-center gap-1 text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                次へ
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
