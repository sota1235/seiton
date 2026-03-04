'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { Loader2, X } from 'lucide-react'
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
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [selectedUserId, setSelectedUserId] = useState('')
  const [prevOpen, setPrevOpen] = useState(false)

  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setSelectedUserId('')
    }
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      if (!dialog.open) dialog.showModal()
    } else {
      if (dialog.open) dialog.close()
    }
  }, [open])

  const handleCancel = useCallback((e: Event) => {
    e.preventDefault()
    onClose()
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedUserId) return
    await onSubmit(selectedUserId)
  }

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-md">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">管理者を追加</h3>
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
          <UserCombobox
            users={users}
            currentUserId={currentUserId}
            excludeUserIds={existingAdminIds}
            selectedUserId={selectedUserId}
            onSelect={setSelectedUserId}
          />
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
            disabled={isSubmitting || !selectedUserId}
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
    </dialog>
  )
}
