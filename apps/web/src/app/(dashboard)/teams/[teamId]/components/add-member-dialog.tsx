'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { FormFooter } from '@/components/form-footer'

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

export function AddMemberDialog({
  open,
  onClose,
  onSubmit,
  isSubmitting,
  existingMemberIds,
  users,
}: AddMemberDialogProps) {
  const [selectedUserId, setSelectedUserId] = useState('')
  const [prevOpen, setPrevOpen] = useState(false)

  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setSelectedUserId('')
    }
  }

  const availableUsers = (users ?? []).filter((u) => !existingMemberIds.includes(u.id))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedUserId) return
    await onSubmit(selectedUserId)
  }

  return (
    <Dialog open={open} onClose={onClose} title="メンバーを追加" className="max-w-md">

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

        <FormFooter
          onCancel={onClose}
          submitLabel="追加する"
          busyLabel="追加中..."
          isSubmitting={isSubmitting}
          disabled={!selectedUserId || availableUsers.length === 0}
          className="pt-2"
        />
      </form>
    </Dialog>
  )
}
