'use client'

import { Plus, Trash2 } from 'lucide-react'

export type Admin = {
  id: string
  userId: string
  name: string
  email: string
  createdAt: string
}

export type AdminListSectionProps = {
  admins: Admin[]
  onRemove: (userId: string) => void
  onAddClick: () => void
  isRemoving: boolean
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function AdminListSection({ admins, onRemove, onAddClick, isRemoving }: AdminListSectionProps) {
  return (
    <section className="border rounded-lg p-5 bg-white">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-gray-900">
          管理者
          {admins.length > 0 && (
            <span className="ml-1.5 text-xs text-gray-400 font-normal">({admins.length})</span>
          )}
        </h3>
        <button
          onClick={onAddClick}
          className="flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          管理者を追加
        </button>
      </div>

      {admins.length === 0 ? (
        <p className="text-sm text-gray-500">管理者がいません。</p>
      ) : (
        <div className="space-y-2">
          {admins.map((admin) => (
            <div
              key={admin.id}
              className="flex items-center justify-between p-3 border rounded-md bg-gray-50"
            >
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium text-gray-900">{admin.name}</span>
                <span className="text-sm text-gray-500">{admin.email}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-gray-400">{formatDate(admin.createdAt)}</span>
                <button
                  onClick={() => onRemove(admin.userId)}
                  disabled={isRemoving}
                  className="text-gray-400 hover:text-red-500 transition-colors disabled:opacity-50"
                  title="管理者を削除"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
