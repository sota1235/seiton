'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { FormFooter } from '@/components/form-footer'
import { UserCombobox } from './user-combobox'

export type OrganizationUser = {
  id: string
  name: string
  email: string
}

export type AddAdminDialogProps = {
  open: boolean
  onClose: () => void
  onSubmit: (userId: string) => Promise<void>
  isSubmitting: boolean
  existingAdminIds: string[]
  users: OrganizationUser[]
  currentUserId?: string | null
}

export function AddAdminDialog({
  open,
  onClose,
  onSubmit,
  isSubmitting,
  existingAdminIds,
  users,
  currentUserId,
}: AddAdminDialogProps) {
  const [selectedUserId, setSelectedUserId] = useState('')
  const [prevOpen, setPrevOpen] = useState(false)

  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setSelectedUserId('')
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedUserId) return
    await onSubmit(selectedUserId)
  }

  return (
    <Dialog open={open} onClose={onClose} title="管理者を追加" className="max-w-md">

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            ユーザー <span className="text-red-500">*</span>
          </label>
          <UserCombobox
            users={users}
            currentUserId={currentUserId}
            excludeUserIds={existingAdminIds}
            selectedUserId={selectedUserId}
            onSelect={setSelectedUserId}
          />
        </div>

        <FormFooter
          onCancel={onClose}
          submitLabel="追加する"
          busyLabel="追加中..."
          isSubmitting={isSubmitting}
          disabled={!selectedUserId}
          className="pt-2"
        />
      </form>
    </Dialog>
  )
}
