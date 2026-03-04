'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { Loader2, X } from 'lucide-react'

export type CreateTeamDialogProps = {
  open: boolean
  onClose: () => void
  onSubmit: (data: { name: string; description: string }) => Promise<void>
  isSubmitting: boolean
}

export function CreateTeamDialog({ open, onClose, onSubmit, isSubmitting }: CreateTeamDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')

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
    await onSubmit({ name, description })
    setName('')
    setDescription('')
  }

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-md">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">チームを作成</h3>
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
            disabled={isSubmitting || !name.trim()}
            className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            {isSubmitting ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                作成中...
              </span>
            ) : (
              '作成する'
            )}
          </button>
        </div>
      </form>
    </dialog>
  )
}
