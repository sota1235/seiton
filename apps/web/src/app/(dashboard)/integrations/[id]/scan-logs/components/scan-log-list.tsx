'use client'

import { Fragment, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { SCAN_SUMMARY_RESOURCE_LABELS } from '@seiton/shared'
import type { ScanSummaryItem } from '@seiton/shared'
import { ErrorBanner } from '@/components/error-banner'
import {
  SCAN_LOG_STATUS_LABELS,
  ScanLogStatusBadge,
  resolveScanLogDisplayStatus,
} from '@/components/scan-log-status-badge'
import { Button, IconButton } from '@/components/ui/button'
import { Table, TableBody, TableHead, TableRow, Td, Th } from '@/components/ui/table'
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
  info: 'bg-muted-foreground',
  warn: 'bg-warning',
  error: 'bg-danger',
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
      <Table>
        <TableHead>
          <Th className="w-0 pr-0">
            <span className="sr-only">詳細</span>
          </Th>
          <Th className="pl-2">実行日時</Th>
          <Th>ステータス</Th>
          <Th>所要時間</Th>
          <Th className="text-right">検出</Th>
          <Th className="text-right">新規</Th>
          <Th className="text-right">更新</Th>
          <Th className="text-right">削除</Th>
          <Th>実行</Th>
        </TableHead>
        <TableBody>
          {items.map((item) => (
            <ScanLogRow key={item.id} integrationId={integrationId} item={item} />
          ))}
        </TableBody>
      </Table>
      {loadError && <ErrorBanner message={loadError} />}
      {nextCursor && (
        <Button onClick={handleLoadMore} busy={isLoadingMore} busyLabel="読み込み中...">
          さらに表示する
        </Button>
      )}
    </div>
  )
}

/** リソース種別ごとの内訳。undefined の列はそのリソースでは対象外（- 表示） */
function ScanSummaryTable({ summary }: { summary: ScanSummaryItem[] }) {
  return (
    <div className="mb-3 overflow-x-auto" data-testid="scan-summary">
      <table className="whitespace-nowrap text-xs">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="py-1.5 pr-6 font-medium">リソース</th>
            <th className="py-1.5 pr-6 text-right font-medium">検出</th>
            <th className="py-1.5 pr-6 text-right font-medium">新規</th>
            <th className="py-1.5 pr-6 text-right font-medium">更新</th>
            <th className="py-1.5 pr-6 text-right font-medium">削除</th>
            <th className="py-1.5 pr-6 text-right font-medium">Credential 作成</th>
            <th className="py-1.5 pr-6 text-right font-medium">Credential 更新</th>
          </tr>
        </thead>
        <tbody>
          {summary.map((item) => (
            <tr key={item.resource} className="border-b last:border-b-0">
              <td className="py-1.5 pr-6">
                {SCAN_SUMMARY_RESOURCE_LABELS[item.resource] ?? item.resource}
              </td>
              <td className="py-1.5 pr-6 text-right tabular-nums">{item.found}</td>
              <td className="py-1.5 pr-6 text-right tabular-nums">{item.created ?? '-'}</td>
              <td className="py-1.5 pr-6 text-right tabular-nums">{item.updated ?? '-'}</td>
              <td className="py-1.5 pr-6 text-right tabular-nums">{item.deleted ?? '-'}</td>
              <td className="py-1.5 pr-6 text-right tabular-nums">{item.credentialsCreated ?? '-'}</td>
              <td className="py-1.5 pr-6 text-right tabular-nums">{item.credentialsUpdated ?? '-'}</td>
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

  function handleRowClick(event: React.MouseEvent) {
    // ボタンは自身の onClick で開閉する
    if ((event.target as Element).closest('button')) return
    // エラーの内容などをコピーするために文字を選んだときは、開閉しない
    if (!window.getSelection()?.toString()) void handleToggle()
  }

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
      <TableRow className="cursor-pointer" data-testid="scan-log-row" onClick={handleRowClick}>
        <Td className="pr-0">
          <IconButton
            label={expanded ? '詳細を閉じる' : '詳細を表示'}
            icon={expanded ? <ChevronDown /> : <ChevronRight />}
            aria-expanded={expanded}
            onClick={() => void handleToggle()}
          />
        </Td>
        {/* 日時表示はブラウザのタイムゾーンに依存するため SSR とのずれを許容する */}
        <Td className="whitespace-nowrap pl-2 text-foreground" suppressHydrationWarning>
          {formatDateTime(item.startedAt)}
        </Td>
        <Td>
          {displayStatus === 'success' ? (
            SCAN_LOG_STATUS_LABELS.success
          ) : (
            <ScanLogStatusBadge status={item.status} startedAt={item.startedAt} />
          )}
        </Td>
        <Td className="whitespace-nowrap">{formatDuration(item.startedAt, item.finishedAt)}</Td>
        <Td className="text-right tabular-nums">{item.locationsFound}</Td>
        <Td className="text-right tabular-nums">{item.locationsNew}</Td>
        <Td className="text-right tabular-nums">{item.locationsUpdated}</Td>
        <Td className="text-right tabular-nums">{item.locationsDeleted}</Td>
        <Td className="whitespace-nowrap">{formatTrigger(item)}</Td>
      </TableRow>
      {expanded && (
        <tr className="bg-muted">
          <td colSpan={9} className="px-4 py-3">
            {displayStatus === 'failed' && item.errorMessage && (
              <p className="mb-2 text-xs text-danger [overflow-wrap:anywhere]">{item.errorMessage}</p>
            )}
            {item.summary && item.summary.length > 0 && (
              <ScanSummaryTable summary={item.summary} />
            )}
            {isLoading && <p className="text-xs text-muted-foreground">読み込み中...</p>}
            {detailError && <p role="alert" className="text-xs text-danger">{detailError}</p>}
            {entries !== null && entries.length === 0 && !item.errorMessage && (
              <p className="text-xs text-muted-foreground">記録された明細はありません。</p>
            )}
            {entries !== null && entries.length > 0 && (
              <ul className="space-y-1.5">
                {entries.map((entry) => (
                  <li key={entry.sequence} className="flex items-start gap-2 text-xs">
                    <span
                      className={`mt-1 inline-block w-2 h-2 shrink-0 rounded-full ${ENTRY_LEVEL_STYLES[entry.level] ?? 'bg-muted-foreground'}`}
                      aria-hidden
                    />
                    <span className="min-w-0">
                      <span className="break-words">{entry.message}</span>
                      {entry.context && (
                        <span className="ml-2 font-mono text-muted-foreground break-all">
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
