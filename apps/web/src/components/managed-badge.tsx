'use client'

import { Lock } from 'lucide-react'

export type ManagedBadgeProps = {
  /** ツールチップに表示するインテグレーション表示名。未指定なら汎用文言 */
  integrationName?: string | null
  className?: string
}

/**
 * インテグレーション接続中のシステム管理レコード（セルフインベントリ）を示すバッジ。
 * Credential / Location / ノートで共通に使う
 * （spec-integration-credential-self-management.md §7.1）。
 */
export function ManagedBadge({ integrationName, className }: ManagedBadgeProps) {
  const title = integrationName
    ? `インテグレーション「${integrationName}」の接続中は seiton が自動管理しています。切断は インテグレーション管理 から行えます`
    : 'インテグレーション接続中は seiton が自動管理しています'

  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded border bg-indigo-50 text-indigo-700 border-indigo-200 shrink-0 ${className ?? ''}`}
    >
      <Lock className="w-3 h-3" />
      seiton 管理
    </span>
  )
}
