'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams } from 'next/navigation'
import NextLink from 'next/link'
import { ArrowLeft, Loader2, ChevronLeft, ChevronRight } from 'lucide-react'
import { AuditHistorySection } from '../../../[nhiId]/components/audit-history-section'
import type { AuditLogEntry } from '../../../[nhiId]/components/audit-history-section'

type Pagination = {
  page: number
  limit: number
  totalCount: number
  totalPages: number
}

export default function SubstanceHistoryPage() {
  const params = useParams()
  const substanceId = params.substanceId as string

  const [loading, setLoading] = useState(true)
  const [logs, setLogs] = useState<AuditLogEntry[]>([])
  const [pagination, setPagination] = useState<Pagination | null>(null)
  const [currentPage, setCurrentPage] = useState(1)

  const fetchHistory = useCallback(async (page: number) => {
    setLoading(true)
    try {
      const res = await fetch(
        `/api/inventory/substances/${substanceId}/history?page=${page}&limit=20`,
      )
      if (!res.ok) throw new Error('Failed to fetch history')
      const data = await res.json()
      setLogs(data.logs)
      setPagination(data.pagination)
      setCurrentPage(page)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [substanceId])

  useEffect(() => {
    fetchHistory(1)
  }, [fetchHistory])

  return (
    <div className="p-8 max-w-4xl">
      <NextLink
        href={`/inventory/substances/${substanceId}`}
        className="text-sm text-blue-600 hover:underline flex items-center gap-1 mb-4"
      >
        <ArrowLeft className="w-4 h-4" />
        Substance 詳細に戻る
      </NextLink>

      <h2 className="text-xl font-bold mb-6">変更履歴</h2>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" />
          <span>読み込み中...</span>
        </div>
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
