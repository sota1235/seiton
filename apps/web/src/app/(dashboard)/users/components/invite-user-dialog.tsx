'use client'

import { useState } from 'react'
import type { UserRole } from '@seiton/shared'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { Field, Select, TextField } from '@/components/ui/field'
import type { SubmitResult } from '@/lib/api-error'

export type InviteUserDialogProps = {
  open: boolean
  onClose: () => void
  onInvite: (input: { email: string; role: UserRole }) => Promise<SubmitResult>
}

export function InviteUserDialog({ open, onClose, onInvite }: InviteUserDialogProps) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<UserRole>('member')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleClose() {
    if (submitting) return
    setEmail('')
    setRole('member')
    setError(null)
    onClose()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    const result = await onInvite({ email: email.trim(), role })
    setSubmitting(false)
    if (result.ok) handleClose()
    else setError(result.error)
  }

  return (
    <Dialog open={open} onClose={handleClose} title="ユーザーを招待">
      <form onSubmit={handleSubmit} className="space-y-4 p-5">
        {error && <ErrorBanner message={error} />}
        <p className="text-sm text-muted-foreground">
          招待メールは送られません。招待したら、このメールアドレスの Google アカウントで seiton
          にログインするよう、本人に伝えてください。
        </p>
        <TextField
          label="メールアドレス"
          type="email"
          required
          maxLength={254}
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field htmlFor="invite-role" label="ロール">
          <Select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as UserRole)}>
            <option value="member">メンバー</option>
            <option value="admin">管理者</option>
          </Select>
        </Field>
        <FormFooter
          onCancel={handleClose}
          submitLabel="招待する"
          busyLabel="招待中..."
          isSubmitting={submitting}
          cancelDisabled={submitting}
          disabled={!email.trim()}
        />
      </form>
    </Dialog>
  )
}
