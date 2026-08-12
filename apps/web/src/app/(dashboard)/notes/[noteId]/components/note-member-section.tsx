'use client'

import Link from 'next/link'
import { KeyRound, MapPin, Plus, X } from 'lucide-react'

export type NoteMemberItem = {
  id: string
  /** 表示ラベル（例: "Stripe / API Key" や "repo-A / STRIPE_KEY"） */
  label: string
  /** サブテキスト（identifier hint や path など） */
  sublabel: string | null
  /** 詳細画面へのリンク */
  href: string
  /** Location の soft delete 済みフラグ */
  deleted?: boolean
}

export type NoteMemberSectionProps = {
  kind: 'credential' | 'location'
  items: NoteMemberItem[]
  onAdd: () => void
  onRemove: (id: string) => void
  isRemoving: boolean
}

export function NoteMemberSection({ kind, items, onAdd, onRemove, isRemoving }: NoteMemberSectionProps) {
  const Icon = kind === 'credential' ? KeyRound : MapPin
  const title = kind === 'credential' ? 'Credentials' : 'Locations'

  return (
    <div className="border rounded-lg p-4 bg-white">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-gray-900">
          {title} ({items.length})
        </h3>
        <button
          onClick={onAdd}
          className="flex items-center gap-1 text-xs px-2.5 py-1 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
        >
          <Plus className="w-3 h-3" />
          追加
        </button>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-gray-400 py-2">
          {kind === 'credential' ? 'Credential' : 'Location'} はまだ紐付いていません。
        </p>
      ) : (
        <ul className="divide-y">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-2 py-2">
              <Icon className="w-4 h-4 text-gray-400 shrink-0" />
              <div className="min-w-0 flex-1">
                <Link href={item.href} className="text-sm text-gray-900 hover:text-blue-600 transition-colors">
                  {item.label}
                </Link>
                {item.deleted && (
                  <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">
                    削除済み
                  </span>
                )}
                {item.sublabel && (
                  <p className="text-xs text-gray-500 truncate">{item.sublabel}</p>
                )}
              </div>
              <button
                onClick={() => onRemove(item.id)}
                disabled={isRemoving}
                title="ノートから外す"
                className="text-gray-400 hover:text-red-500 transition-colors disabled:opacity-50 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
