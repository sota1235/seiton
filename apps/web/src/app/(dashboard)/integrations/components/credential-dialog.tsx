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
  // 開くたびにフォームを再マウントし、前回入力した秘密情報をメモリ上に残さない
  const [formKey, setFormKey] = useState(0)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) dialog.showModal()
      setError(null)
    } else {
      if (dialog.open) dialog.close()
      // 閉じた時点でフォームを再マウントする。開いた時に破棄する方式だと
      // 入力済みの秘密情報が閉じている間ずっと state に残ってしまう
      setFormKey((k) => k + 1)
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
      const res = await fetch(`/api/integrations/${integrationId}/credential`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        setError(typeof data.error === 'string' ? data.error : '削除に失敗しました')
        return
      }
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

      <div className="p-5 space-y-4">
        {hasExistingCredential && (
          <p className="text-xs text-amber-600">
            保存済みの認証情報は表示できません。入力した内容で全項目が上書きされます。
          </p>
        )}
        {integrationType === 'gcp' && (
          <GCPCredentialForm
            key={formKey}
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
          />
        )}
        {integrationType === 'github' && (
          <GitHubCredentialForm
            key={formKey}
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
