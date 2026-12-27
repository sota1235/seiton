'use client'

import { Fragment } from 'react'
import { isScannableIntegrationType } from '@seiton/shared'
import { IntegrationIcon } from '@/components/icons'
import { ScanLogStatusBadge, resolveScanLogDisplayStatus } from '@/components/scan-log-status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { List, ListRow } from '@/components/ui/list'
import { cn, formatDateTime } from '@/lib/utils'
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
    <List data-testid="integration-list">
      {items.map((item) => (
        <IntegrationRow key={item.id} item={item} canScan={canScan} />
      ))}
    </List>
  )
}

function IntegrationRow({ item, canScan }: { item: IntegrationListItem; canScan: boolean }) {
  const { isScanning, scanError, startScan } = useIntegrationScan({
    integrationId: item.id,
    updatedAt: item.updatedAt,
    lastScannedAt: item.lastScannedAt,
  })

  const isScannable = isScannableIntegrationType(item.type)

  return (
    <ListRow
      data-testid="integration-row"
      href={`/integrations/${item.id}`}
      icon={
        <IntegrationIcon type={item.type} className="w-6 h-6 shrink-0" muted={item.status === 'disconnected'} />
      }
      title={item.displayName}
      badge={<ConnectionBadge item={item} />}
      description={item.summary.map((part, index) => (
        <Fragment key={index}>
          {/* 読み上げとコピーで前の項目とつながらないよう、空白を置く */}
          {index > 0 && ' '}
          <span className={cn(index > 0 && 'ml-2', part.emphasis && 'font-medium text-warning')}>{part.text}</span>
        </Fragment>
      ))}
      meta={isScannable && <ScanSummary item={item} />}
      actions={
        canScan &&
        isScannable &&
        item.status !== 'disconnected' && (
          <Button size="sm" busy={isScanning} busyLabel="スキャン中..." onClick={startScan}>
            スキャン実行
          </Button>
        )
      }
    >
      {scanError && <p className="mt-2 text-xs text-danger">{scanError}</p>}
    </ListRow>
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
      <>
        {!isSuccess && (
          <ScanLogStatusBadge status={status} startedAt={startedAt} prefix="スキャン" />
        )}
        {/* 狭い画面では、ステータスがあるときだけ日時を省く */}
        <span className={isSuccess ? undefined : 'hidden sm:inline'} suppressHydrationWarning>{formatDateTime(startedAt)}</span>
      </>
    )
  }
  return (
    <span suppressHydrationWarning>
      {item.lastScannedAt ? formatDateTime(item.lastScannedAt) : '未スキャン'}
    </span>
  )
}

/** 接続そのものに問題があるときだけ出すバッジ */
function ConnectionBadge({ item }: { item: IntegrationListItem }) {
  if (item.status === 'disconnected') return <Badge>切断済み</Badge>
  if (usesStoredCredential(item.type) && !item.hasCredential) return <Badge tone="warning">認証情報未設定</Badge>
  return null
}
