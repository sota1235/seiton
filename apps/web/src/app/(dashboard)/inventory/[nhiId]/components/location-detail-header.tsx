'use client'

import { LinkStatusBadge } from '../../components/link-status-badge'

const SCANNER_MANAGED_HINT = 'スキャナが検出した Location は編集・削除できません'

export type LocationDetailHeaderProps = {
  identifier: string
  isLinked: boolean
  /** 手動作成の Location のみ編集・削除できる */
  isManual: boolean
  onEdit: () => void
  onDelete: () => void
}

export function LocationDetailHeader({
  identifier,
  isLinked,
  isManual,
  onEdit,
  onDelete,
}: LocationDetailHeaderProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 mb-6">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
        <h2 className="text-xl font-bold font-mono min-w-0 truncate">{identifier}</h2>
        <LinkStatusBadge isLinked={isLinked} />
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={onEdit}
          disabled={!isManual}
          title={isManual ? undefined : SCANNER_MANAGED_HINT}
          className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:hover:bg-transparent"
        >
          編集
        </button>
        <button
          onClick={onDelete}
          disabled={!isManual}
          title={isManual ? undefined : SCANNER_MANAGED_HINT}
          className="text-sm px-4 py-2 rounded border border-red-200 text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50 disabled:hover:bg-transparent"
        >
          削除
        </button>
      </div>
    </div>
  )
}
