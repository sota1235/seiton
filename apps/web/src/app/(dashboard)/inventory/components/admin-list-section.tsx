'use client'

import { Trash2 } from 'lucide-react'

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
    <section>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-gray-700">管理者</h3>
        <button
          onClick={onAddClick}
          className="text-xs px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
        >
          + 管理者を追加
        </button>
      </div>

      {admins.length === 0 ? (
        <div className="text-center py-8 text-muted-foreground">
          <p>管理者がいません。</p>
        </div>
      ) : (
        <div className="border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-gray-600">名前</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">メールアドレス</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">追加日</th>
                <th className="text-right px-4 py-3 font-medium text-gray-600">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {admins.map((admin) => (
                <tr key={admin.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3 font-medium text-gray-900">{admin.name}</td>
                  <td className="px-4 py-3 text-gray-600">{admin.email}</td>
                  <td className="px-4 py-3 text-gray-500 text-xs">{formatDate(admin.createdAt)}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => onRemove(admin.userId)}
                      disabled={isRemoving}
                      className="text-gray-400 hover:text-red-500 transition-colors disabled:opacity-50"
                      title="管理者を削除"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
