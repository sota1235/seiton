'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { FormFooter } from '@/components/form-footer'
import { Field, Select } from '@/components/ui/field'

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
        {availableUsers.length === 0 ? (
          <p className="text-sm text-muted-foreground">追加できるユーザーがいません。</p>
        ) : (
          <Field htmlFor="team-member" label="ユーザー" required>
            <Select
              id="team-member"
              required
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
            >
              <option value="">ユーザーを選択してください</option>
              {availableUsers.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name} ({user.email})
                </option>
              ))}
            </Select>
          </Field>
        )}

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
