'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { TextField } from '@/components/ui/field'

const API_BASE = '/api/settings/services'

type AddServiceDialogProps = {
  open: boolean
  onClose: () => void
  onCreated: () => void
}

export function AddServiceDialog({ open, onClose, onCreated }: AddServiceDialogProps) {
  const [name, setName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleClose() {
    setName('')
    setError(null)
    setSubmitting(false)
    onClose()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch(API_BASE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      })
      if (res.ok) {
        handleClose()
        await onCreated()
      } else {
        const data = await res.json()
        setError(data.error ?? '追加に失敗しました。')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} title="カスタムサービスを追加" className="max-w-sm">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        {error && <ErrorBanner message={error} />}

        <TextField
          label="サービス名"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="例: Stripe"
          maxLength={100}
          autoFocus
        />

        <FormFooter
          onCancel={handleClose}
          submitLabel="追加する"
          busyLabel="追加中..."
          isSubmitting={submitting}
          disabled={!name.trim()}
        />
      </form>
    </Dialog>
  )
}
