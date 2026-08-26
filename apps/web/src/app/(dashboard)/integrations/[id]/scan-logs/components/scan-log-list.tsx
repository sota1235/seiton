'use client'

import { Fragment, useState } from 'react'
import { SCAN_SUMMARY_RESOURCE_LABELS } from '@seiton/shared'
import type { ScanSummaryItem } from '@seiton/shared'
import { ScanLogStatusBadge, resolveScanLogDisplayStatus } from '@/components/scan-log-status-badge'
import { formatDateTime } from '@/lib/utils'
import { formatDuration, formatTrigger } from './scan-log-format'

export type ScanLogListItem = {
  id: string
  status: string
  trigger: string | null
  triggeredByName: string | null
  locationsFound: number
  locationsNew: number
  locationsUpdated: number
  locationsDeleted: number
  summary: ScanSummaryItem[] | null
  errorMessage: string | null
  startedAt: string
  finishedAt: string | null
}

export type ScanLogEntryItem = {
  sequence: number
  level: string
  message: string
  context: Record<string, unknown> | null
}

/** 失敗時は null を返す簡易 fetch。ローディング・エラー文言は呼び出し側で管理する */
async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    return await res.json() as T
  } catch {
    return null
  }
}

const ENTRY_LEVEL_STYLES: Record<string, string> = {
  info: 'bg-gray-400',
  warn: 'bg-amber-500',
  error: 'bg-red-500',
}

export function ScanLogList({
  integrationId,
  initialItems,
  initialNextCursor,
}: {
  integrationId: string
  initialItems: ScanLogListItem[]
  initialNextCursor: string | null
}) {
  const [items, setItems] = useState(initialItems)
  const [nextCursor, setNextCursor] = useState(initialNextCursor)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  async function handleLoadMore() {
    if (!nextCursor) return
    setIsLoadingMore(true)
    setLoadError(null)
    const data = await fetchJson<{ items: ScanLogListItem[]; nextCursor: string | null }>(
      `/api/integrations/${integrationId}/scan-logs?cursor=${encodeURIComponent(nextCursor)}`,
    )
    if (data) {
      setItems((prev) => [...prev, ...data.items])
      setNextCursor(data.nextCursor)
    } else {
      setLoadError('履歴の読み込みに失敗しました')
    }
    setIsLoadingMore(false)
  }

  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">まだスキャンが実行されていません。</p>
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto border rounded-lg bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-gray-50 text-left text-xs text-gray-500">
              <th className="px-4 py-2 font-medium">実行日時</th>
              <th className="px-4 py-2 font-medium">ステータス</th>
              <th className="px-4 py-2 font-medium">所要時間</th>
              <th className="px-4 py-2 font-medium text-right">検出</th>
              <th className="px-4 py-2 font-medium text-right">新規</th>
              <th className="px-4 py-2 font-medium text-right">更新</th>
              <th className="px-4 py-2 font-medium text-right">削除</th>
              <th className="px-4 py-2 font-medium">実行</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <ScanLogRow key={item.id} integrationId={integrationId} item={item} />
            ))}
          </tbody>
        </table>
      </div>
      {loadError && <p className="text-xs text-red-600">{loadError}</p>}
      {nextCursor && (
        <button
          onClick={handleLoadMore}
          disabled={isLoadingMore}
          className="px-3 py-1.5 text-xs rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
        >
          {isLoadingMore ? '読み込み中...' : 'さらに表示'}
        </button>
      )}
    </div>
  )
}

/** リソース種別ごとの内訳。undefined の列はそのリソースでは対象外（- 表示） */
function ScanSummaryTable({ summary }: { summary: ScanSummaryItem[] }) {
  return (
    <div className="mb-3 overflow-x-auto" data-testid="scan-summary">
      <table className="text-xs border rounded-md bg-white">
        <thead>
          <tr className="border-b text-left text-gray-500">
            <th className="px-3 py-1.5 font-medium">リソース</th>
            <th className="px-3 py-1.5 font-medium text-right">検出</th>
            <th className="px-3 py-1.5 font-medium text-right">新規</th>
            <th className="px-3 py-1.5 font-medium text-right">更新</th>
            <th className="px-3 py-1.5 font-medium text-right">削除</th>
            <th className="px-3 py-1.5 font-medium text-right">Credential 作成</th>
            <th className="px-3 py-1.5 font-medium text-right">Credential 更新</th>
          </tr>
        </thead>
        <tbody>
          {summary.map((item) => (
            <tr key={item.resource} className="border-b last:border-b-0">
              <td className="px-3 py-1.5 whitespace-nowrap">
                {SCAN_SUMMARY_RESOURCE_LABELS[item.resource] ?? item.resource}
              </td>
              <td className="px-3 py-1.5 text-right tabular-nums">{item.found}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{item.created ?? '-'}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{item.updated ?? '-'}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{item.deleted ?? '-'}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{item.credentialsCreated ?? '-'}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{item.credentialsUpdated ?? '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ScanLogRow({
  integrationId,
  item,
}: {
  integrationId: string
  item: ScanLogListItem
}) {
  const [expanded, setExpanded] = useState(false)
  const [entries, setEntries] = useState<ScanLogEntryItem[] | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  async function handleToggle() {
    const next = !expanded
    setExpanded(next)
    if (!next || entries !== null || isLoading) return

    setIsLoading(true)
    setDetailError(null)
    const data = await fetchJson<{ entries: ScanLogEntryItem[] }>(
      `/api/integrations/${integrationId}/scan-logs/${item.id}`,
    )
    if (data) {
      setEntries(data.entries)
    } else {
      setDetailError('詳細の読み込みに失敗しました')
    }
    setIsLoading(false)
  }

  const displayStatus = resolveScanLogDisplayStatus(item.status, item.startedAt)

  return (
    <Fragment>
      <tr className="border-b last:border-b-0" data-testid="scan-log-row">
        {/* 日時表示はブラウザのタイムゾーンに依存するため SSR とのずれを許容する */}
        <td className="px-4 py-2 whitespace-nowrap" suppressHydrationWarning>
          {formatDateTime(item.startedAt)}
        </td>
        <td className="px-4 py-2">
          <ScanLogStatusBadge status={item.status} startedAt={item.startedAt} />
        </td>
        <td className="px-4 py-2 whitespace-nowrap">{formatDuration(item.startedAt, item.finishedAt)}</td>
        <td className="px-4 py-2 text-right tabular-nums">{item.locationsFound}</td>
        <td className="px-4 py-2 text-right tabular-nums">{item.locationsNew}</td>
        <td className="px-4 py-2 text-right tabular-nums">{item.locationsUpdated}</td>
        <td className="px-4 py-2 text-right tabular-nums">{item.locationsDeleted}</td>
        <td className="px-4 py-2 whitespace-nowrap">{formatTrigger(item)}</td>
        <td className="px-4 py-2 text-right">
          <button
            onClick={handleToggle}
            aria-expanded={expanded}
            className="px-2 py-1 text-xs whitespace-nowrap rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            {expanded ? '詳細を閉じる' : '詳細を表示'}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="border-b last:border-b-0 bg-gray-50">
          <td colSpan={9} className="px-4 py-3">
            {displayStatus === 'failed' && item.errorMessage && (
              <p className="mb-2 text-xs text-red-600 break-words">{item.errorMessage}</p>
            )}
            {item.summary && item.summary.length > 0 && (
              <ScanSummaryTable summary={item.summary} />
            )}
            {isLoading && <p className="text-xs text-muted-foreground">読み込み中...</p>}
            {detailError && <p className="text-xs text-red-600">{detailError}</p>}
            {entries !== null && entries.length === 0 && !item.errorMessage && (
              <p className="text-xs text-muted-foreground">記録された明細はありません。</p>
            )}
            {entries !== null && entries.length > 0 && (
              <ul className="space-y-1.5">
                {entries.map((entry) => (
                  <li key={entry.sequence} className="flex items-start gap-2 text-xs">
                    <span
                      className={`mt-1 inline-block w-2 h-2 shrink-0 rounded-full ${ENTRY_LEVEL_STYLES[entry.level] ?? 'bg-gray-400'}`}
                      aria-hidden
                    />
                    <span className="min-w-0">
                      <span className="break-words">{entry.message}</span>
                      {entry.context && (
                        <span className="ml-2 font-mono text-gray-400 break-all">
                          {JSON.stringify(entry.context)}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </td>
        </tr>
      )}
    </Fragment>
  )
}
