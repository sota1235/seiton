'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'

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
    <span className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-600/10">
      {summary}
    </span>
  )
}

function DetailsSection({ details }: { details: Record<string, unknown> }) {
  const [open, setOpen] = useState(false)

  const entries = Object.entries(details)
  if (entries.length === 0) return null

  return (
    <div className="mt-1.5">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 transition-colors"
      >
        {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        詳細情報
      </button>
      {open && (
        <pre className="mt-1 p-2 bg-gray-50 border rounded text-xs text-gray-700 overflow-x-auto max-h-48 overflow-y-auto">
          {JSON.stringify(details, null, 2)}
        </pre>
      )}
    </div>
  )
}

function ScannerPermissionsView({ data }: { data: ScannerPermissions }) {
  return (
    <div>
      {data.summary ? (
        <ScannerSummaryBadge summary={data.summary} />
      ) : (
        <span className="text-gray-400">—</span>
      )}
      {data.details && Object.keys(data.details).length > 0 && (
        <DetailsSection details={data.details} />
      )}
    </div>
  )
}

function ManualPermissionsView({ data }: { data: ManualPermissions }) {
  if (!data.freeText) {
    return <span className="text-gray-400">—</span>
  }

  return (
    <div className="whitespace-pre-wrap text-sm text-gray-900">
      {data.freeText}
    </div>
  )
}

function FallbackPermissionsView({ data }: { data: Record<string, unknown> }) {
  return (
    <pre className="p-2 bg-gray-50 border rounded text-xs text-gray-700 overflow-x-auto max-h-48 overflow-y-auto">
      {JSON.stringify(data, null, 2)}
    </pre>
  )
}

export type PermissionsDisplayProps = {
  permissions: unknown
}

export function PermissionsDisplay({ permissions }: PermissionsDisplayProps) {
  if (permissions == null) {
    return <span className="text-gray-400">—</span>
  }

  // レガシーな文字列データへの後方互換対応
  if (typeof permissions === 'string') {
    return <span>{permissions}</span>
  }

  if (typeof permissions !== 'object') {
    return <span className="text-gray-400">—</span>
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
