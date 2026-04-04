'use client'

import { useRef, useEffect, useCallback, useState } from 'react'
import { X } from 'lucide-react'
import { GCPCredentialForm, GitHubCredentialForm } from './credential-forms'

type CredentialDialogProps = {
  open: boolean
  onClose: () => void
  integrationId: string
  integrationType: string
  hasExistingCredential: boolean
  onSaved: () => void
}

export function CredentialDialog({
  open,
  onClose,
  integrationId,
  integrationType,
  hasExistingCredential,
  onSaved,
}: CredentialDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) dialog.showModal()
    } else {
      if (dialog.open) dialog.close()
    }
  }, [open])

  const handleCancel = useCallback(
    (e: Event) => {
      e.preventDefault()
      onClose()
    },
    [onClose],
  )

  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.addEventListener('cancel', handleCancel)
    return () => dialog?.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  async function handleSubmit(formData: Record<string, unknown>) {
    setIsSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/integrations/${integrationId}/credential`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        setError(typeof data.error === 'string' ? data.error : '保存に失敗しました')
        return
      }
      onSaved()
      onClose()
    } catch {
      setError('保存に失敗しました')
    } finally {
      setIsSaving(false)
    }
  }

  async function handleDelete() {
    if (!confirm('認証情報を削除しますか？スキャン実行時にエラーになります。')) return
    setIsDeleting(true)
    setError(null)
    try {
      await fetch(`/api/integrations/${integrationId}/credential`, { method: 'DELETE' })
      onSaved()
      onClose()
    } catch {
      setError('削除に失敗しました')
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-lg p-0">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">
          {hasExistingCredential ? '認証情報を更新' : '認証情報を設定'}
        </h3>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5">
        {integrationType === 'gcp' && (
          <GCPCredentialForm
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
          />
        )}
        {integrationType === 'github' && (
          <GitHubCredentialForm
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
          />
        )}
        {integrationType !== 'gcp' && integrationType !== 'github' && (
          <p className="text-sm text-gray-500">
            このインテグレーションタイプの認証情報設定はまだサポートされていません。
          </p>
        )}
      </div>

      {hasExistingCredential && (
        <div className="px-5 pb-4 border-t pt-4">
          <button
            onClick={handleDelete}
            disabled={isDeleting}
            className="text-xs text-red-600 hover:text-red-800 disabled:opacity-50"
          >
            {isDeleting ? '削除中...' : '認証情報を削除'}
          </button>
        </div>
      )}
    </dialog>
  )
}
