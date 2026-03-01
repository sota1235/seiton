'use client'

import { useState } from 'react'
import { Loader2, X } from 'lucide-react'

export type OrganizationUser = {
  id: string
  name: string
  email: string
}

export type AddMemberDialogProps = {
  open: boolean
  onClose: () => void
  onSubmit: (userId: string) => Promise<void>
  isSubmitting: boolean
  existingMemberIds: string[]
  users: OrganizationUser[]
}

function AddMemberDialogContent({
  onClose,
  onSubmit,
  isSubmitting,
  existingMemberIds,
  users,
}: Omit<AddMemberDialogProps, 'open'>) {
  const [selectedUserId, setSelectedUserId] = useState('')

  const availableUsers = users.filter((u) => !existingMemberIds.includes(u.id))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedUserId) return
    await onSubmit(selectedUserId)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-md mx-4">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h3 className="text-sm font-semibold text-gray-900">メンバーを追加</h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              ユーザー <span className="text-red-500">*</span>
            </label>
            {availableUsers.length === 0 ? (
              <p className="text-sm text-gray-500">追加可能なユーザーがいません。</p>
            ) : (
              <select
                required
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
              >
                <option value="">ユーザーを選択してください</option>
                {availableUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name} ({user.email})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2 justify-end pt-2">
            <button
              type="button"
              onClick={onClose}
              className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !selectedUserId || availableUsers.length === 0}
              className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
            >
              {isSubmitting ? (
                <span className="flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  追加中...
                </span>
              ) : (
                '追加する'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export function AddMemberDialog({ open, ...rest }: AddMemberDialogProps) {
  if (!open) return null
  // Remounting on open ensures form state is reset
  return <AddMemberDialogContent key="add-member-dialog" {...rest} />
}
