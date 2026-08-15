'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Dialog } from '@/components/dialog'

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
        setError(data.error ?? '作成に失敗しました。')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} title="カスタムサービスを追加" className="max-w-sm">

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        {error && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {error}
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            サービス名
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例: Stripe"
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            maxLength={100}
            autoFocus
          />
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="text-sm px-3 py-1.5 rounded-md border text-gray-700 hover:bg-gray-50 transition-colors"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={submitting || !name.trim()}
            className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md bg-gray-900 text-white hover:bg-gray-700 disabled:opacity-50 transition-colors"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            作成
          </button>
        </div>
      </form>
    </Dialog>
  )
}
