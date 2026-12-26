'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { FormFooter } from '@/components/form-footer'

export type CreateTeamDialogProps = {
  open: boolean
  onClose: () => void
  onSubmit: (data: { name: string; description: string }) => Promise<void>
  isSubmitting: boolean
}

export function CreateTeamDialog({ open, onClose, onSubmit, isSubmitting }: CreateTeamDialogProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await onSubmit({ name, description })
    setName('')
    setDescription('')
  }

  return (
    <Dialog open={open} onClose={onClose} title="チームを作成" className="max-w-md">

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            チーム名 <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: Platform"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">説明</label>
          <textarea
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 resize-none"
            rows={3}
            placeholder="チームの説明（任意）"
          />
        </div>

        <FormFooter
          onCancel={onClose}
          submitLabel="作成する"
          busyLabel="作成中..."
          isSubmitting={isSubmitting}
          disabled={!name.trim()}
          className="pt-2"
        />
      </form>
    </Dialog>
  )
}
