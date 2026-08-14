'use client'

import { useState } from 'react'
import { Plus, X } from 'lucide-react'

export type NoteAdmin = {
  userId: string
  name: string
  email: string
}

export type AdminCandidate = {
  id: string
  name: string
  email: string
}

export type NoteAdminSectionProps = {
  admins: NoteAdmin[]
  candidates: AdminCandidate[]
  /** 成功時 true を返す。失敗時は選択状態を保持する */
  onAdd: (userId: string) => Promise<boolean>
  onRemove: (userId: string) => void
  isSubmitting: boolean
}

export function NoteAdminSection({ admins, candidates, onAdd, onRemove, isSubmitting }: NoteAdminSectionProps) {
  const [isAdding, setIsAdding] = useState(false)
  const [selectedUserId, setSelectedUserId] = useState('')

  const adminIds = new Set(admins.map((a) => a.userId))
  const available = candidates.filter((c) => !adminIds.has(c.id))

  async function handleAdd() {
    if (!selectedUserId) return
    const ok = await onAdd(selectedUserId)
    if (!ok) return
    setSelectedUserId('')
    setIsAdding(false)
  }

  return (
    <div className="border rounded-lg p-4 bg-white" data-testid="note-admins-section">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-gray-900">管理者 ({admins.length})</h3>
        {!isAdding && (
          <button
            onClick={() => setIsAdding(true)}
            className="flex items-center gap-1 text-xs px-2.5 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            <Plus className="w-3 h-3" />
            追加
          </button>
        )}
      </div>

      <ul className="divide-y">
        {admins.map((admin) => (
          <li key={admin.userId} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-gray-900">{admin.name}</p>
              <p className="text-xs text-gray-500 truncate">{admin.email}</p>
            </div>
            <button
              onClick={() => onRemove(admin.userId)}
              disabled={isSubmitting || admins.length <= 1}
              title={admins.length <= 1 ? '最後の管理者は削除できません' : '管理者から外す'}
              className="text-gray-400 hover:text-red-500 transition-colors disabled:opacity-30 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </li>
        ))}
      </ul>

      {isAdding && (
        <div className="flex items-center gap-2 mt-3 pt-3 border-t">
          <select
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            className="flex-1 text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          >
            <option value="">ユーザーを選択...</option>
            {available.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name} ({user.email})
              </option>
            ))}
          </select>
          <button
            onClick={handleAdd}
            disabled={isSubmitting || !selectedUserId}
            className="text-sm px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            追加
          </button>
          <button
            onClick={() => setIsAdding(false)}
            className="text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            キャンセル
          </button>
        </div>
      )}
    </div>
  )
}
