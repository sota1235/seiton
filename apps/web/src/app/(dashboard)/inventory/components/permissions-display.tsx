'use client'

import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'

/**
 * permissions jsonb の表示コンポーネント。
 * source フィールドに応じてレンダリングを切り替える拡張可能な設計。
 * 新しい source タイプを追加する場合は renderBySource に分岐を追加する。
 */

type ScannerPermissions = {
  source: 'scanner'
  summary?: string
  details?: Record<string, unknown>
}

type ManualPermissions = {
  source: 'manual'
  freeText?: string
}

type PermissionsData = ScannerPermissions | ManualPermissions | { source: string; [key: string]: unknown }

function isScannerPermissions(data: PermissionsData): data is ScannerPermissions {
  return data.source === 'scanner'
}

function isManualPermissions(data: PermissionsData): data is ManualPermissions {
  return data.source === 'manual'
}

function ScannerSummaryBadge({ summary }: { summary: string }) {
  return (
    <Badge>{summary}</Badge>
  )
}

function DetailsSection({ details }: { details: Record<string, unknown> }) {
  if (Object.keys(details).length === 0) return null

  return (
    <details className="mt-1.5">
      <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">詳細情報</summary>
      <JsonBlock value={details} className="mt-1" />
    </details>
  )
}

function JsonBlock({ value, className }: { value: unknown; className?: string }) {
  return (
    <pre className={cn('max-h-48 overflow-auto rounded bg-muted p-2 text-xs', className)}>
      {JSON.stringify(value, null, 2)}
    </pre>
  )
}

function ScannerPermissionsView({ data }: { data: ScannerPermissions }) {
  return (
    <div>
      {data.summary ? (
        <ScannerSummaryBadge summary={data.summary} />
      ) : (
        <span className="text-muted-foreground">—</span>
      )}
      {data.details && Object.keys(data.details).length > 0 && (
        <DetailsSection details={data.details} />
      )}
    </div>
  )
}

function ManualPermissionsView({ data }: { data: ManualPermissions }) {
  if (!data.freeText) {
    return <span className="text-muted-foreground">—</span>
  }

  return (
    <div className="whitespace-pre-wrap text-sm">
      {data.freeText}
    </div>
  )
}

function FallbackPermissionsView({ data }: { data: Record<string, unknown> }) {
  return <JsonBlock value={data} />
}

/** 表示できる権限の記録があるか。記録がないときは項目ごと出さない */
export function hasPermissions(permissions: unknown): boolean {
  if (typeof permissions === 'string') return permissions !== ''
  if (typeof permissions !== 'object' || permissions === null) return false
  const data = permissions as PermissionsData
  if (isScannerPermissions(data)) return Boolean(data.summary) || Object.keys(data.details ?? {}).length > 0
  if (isManualPermissions(data)) return Boolean(data.freeText)
  return Object.keys(data).length > 0
}

export type PermissionsDisplayProps = {
  permissions: unknown
}

export function PermissionsDisplay({ permissions }: PermissionsDisplayProps) {
  if (permissions == null) {
    return <span className="text-muted-foreground">—</span>
  }

  // レガシーな文字列データへの後方互換対応
  if (typeof permissions === 'string') {
    return <span>{permissions}</span>
  }

  if (typeof permissions !== 'object') {
    return <span className="text-muted-foreground">—</span>
  }

  const data = permissions as PermissionsData

  if (!data.source) {
    return <FallbackPermissionsView data={data as Record<string, unknown>} />
  }

  if (isScannerPermissions(data)) {
    return <ScannerPermissionsView data={data} />
  }

  if (isManualPermissions(data)) {
    return <ManualPermissionsView data={data} />
  }

  // 未知の source タイプ: フォールバック表示
  return <FallbackPermissionsView data={data as Record<string, unknown>} />
}
