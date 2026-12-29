'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { FormFooter } from '@/components/form-footer'
import { Field, Input, Textarea } from '@/components/ui/field'

export type CreateTeamDialogProps = {
  open: boolean
  onClose: () => void
  /** 作成できたら true を返す。false のときは、入力を残したまま開いておく */
  onSubmit: (data: { name: string; description: string }) => Promise<boolean>
  isSubmitting: boolean
}

export function CreateTeamDialog({ open, onClose, onSubmit, isSubmitting }: CreateTeamDialogProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const created = await onSubmit({ name, description })
    // 失敗したとき（同じ名前のチームがある、ログインが切れているなど）は、入力を消さない
    if (!created) return
    setName('')
    setDescription('')
  }

  return (
    <Dialog open={open} onClose={onClose} title="チームを作成" className="max-w-md">

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <Field htmlFor="team-name" label="チーム名" required>
          <Input
            id="team-name"
            required
            maxLength={50}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例: Platform"
          />
        </Field>

        <Field htmlFor="team-description" label="説明">
          <Textarea
            id="team-description"
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="チームの説明（任意）"
          />
        </Field>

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
