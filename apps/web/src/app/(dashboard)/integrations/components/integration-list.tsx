'use client'

import NextLink from 'next/link'
import { ChevronRight } from 'lucide-react'
import { IntegrationIcon } from '@/components/icons'
import { ScanLogStatusBadge, resolveScanLogDisplayStatus } from '@/components/scan-log-status-badge'
import { formatDateTime } from '@/lib/utils'
import { usesStoredCredential, type IntegrationSummaryPart } from '../integration-summary'
import type { LatestScanLogInfo } from './last-scan-status'
import { useIntegrationScan } from './use-integration-scan'

export type IntegrationListItem = {
  id: string
  type: string
  status: string
  displayName: string
  updatedAt: string
  lastScannedAt: string | null
  /** 種別と接続先を見分けるための 1 行要約（buildIntegrationSummary の結果） */
  summary: IntegrationSummaryPart[]
  /** キーを預からない種別（AWS）では常に false。表示は usesStoredCredential(type) で判定する */
  hasCredential: boolean
  latestScanLog: LatestScanLogInfo | null
}

/**
 * インテグレーション一覧。1 行 = 1 接続で、行全体が詳細ページへのリンク。
 * 設定・認証情報・切断などの操作は詳細ページに置き、一覧には状態の見渡しと
 * 日常操作である「スキャン実行」だけを残す
 */
export function IntegrationList({
  items,
  canScan,
}: {
  items: IntegrationListItem[]
  canScan: boolean
}) {
  return (
    <ul className="border rounded-lg bg-white divide-y" data-testid="integration-list">
      {items.map((item) => (
        <IntegrationRow key={item.id} item={item} canScan={canScan} />
      ))}
    </ul>
  )
}

function IntegrationRow({ item, canScan }: { item: IntegrationListItem; canScan: boolean }) {
  const { isScanning, scanError, startScan } = useIntegrationScan({
    integrationId: item.id,
    updatedAt: item.updatedAt,
    lastScannedAt: item.lastScannedAt,
  })

  return (
    <li className="relative px-4 py-3" data-testid="integration-row">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* 行全体をクリック可能にする（after: で行を覆う）。スキャン実行ボタンは z-10 で上に出す */}
        <NextLink
          href={`/integrations/${item.id}`}
          className="flex items-center gap-3 min-w-0 grow basis-64 after:absolute after:inset-0 after:content-['']"
        >
          <IntegrationIcon
            type={item.type}
            className="w-6 h-6 shrink-0"
            muted={item.status === 'disconnected'}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="text-sm font-medium break-words">{item.displayName}</p>
              {item.status === 'disconnected' ? (
                <Badge className="bg-gray-100 text-gray-600 border-gray-200">切断済み</Badge>
              ) : (
                usesStoredCredential(item.type) && !item.hasCredential && (
                  <Badge className="bg-amber-50 text-amber-700 border-amber-200">認証情報未設定</Badge>
                )
              )}
            </div>
            <p className="text-xs text-muted-foreground truncate">
              {item.summary.map((part, index) => (
                <span key={index}>
                  {index > 0 && ' ・ '}
                  <span className={part.emphasis ? 'text-blue-600 font-medium' : undefined}>{part.text}</span>
                </span>
              ))}
            </p>
          </div>
        </NextLink>
        <div className="flex items-center gap-3 ml-auto">
          <ScanSummary item={item} />
          {canScan && item.status !== 'disconnected' && (
            <button
              onClick={startScan}
              disabled={isScanning}
              className="relative z-10 px-3 py-1.5 text-xs whitespace-nowrap rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
            >
              {isScanning ? 'スキャン中...' : 'スキャン実行'}
            </button>
          )}
          <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
        </div>
      </div>
      {scanError && (
        <p className="mt-2 text-xs text-red-600">{scanError}</p>
      )}
    </li>
  )
}

/**
 * 最新のスキャンの日時。正常に終わったものは日時だけを出し、対応や待ちが必要な状態のときだけ
 * ステータスを添える。データの鮮度（最終スキャン）と履歴への導線は詳細ヘッダーの LastScanStatus に任せる。
 * 日時はブラウザのタイムゾーンで整形するため、日時を直接含む要素に suppressHydrationWarning を付ける
 */
function ScanSummary({ item }: { item: IntegrationListItem }) {
  if (item.latestScanLog) {
    const { status, startedAt } = item.latestScanLog
    const isSuccess = resolveScanLogDisplayStatus(status, startedAt) === 'success'
    return (
      <span className="flex items-center gap-2 text-xs text-muted-foreground whitespace-nowrap">
        {!isSuccess && (
          <ScanLogStatusBadge status={status} startedAt={startedAt} prefix="スキャン" />
        )}
        {/* 狭い画面では、ステータスがあるときだけ日時を省く */}
        <span className={isSuccess ? undefined : 'hidden sm:inline'} suppressHydrationWarning>{formatDateTime(startedAt)}</span>
      </span>
    )
  }
  return (
    <span className="text-xs text-muted-foreground whitespace-nowrap" suppressHydrationWarning>
      {item.lastScannedAt ? formatDateTime(item.lastScannedAt) : '未スキャン'}
    </span>
  )
}

function Badge({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className={`inline-block px-2 py-0.5 text-xs whitespace-nowrap rounded-full border ${className}`}>
      {children}
    </span>
  )
}
