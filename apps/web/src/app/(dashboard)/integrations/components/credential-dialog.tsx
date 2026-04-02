'use client'

import { useRef, useEffect, useCallback, useState } from 'react'
import { X } from 'lucide-react'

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
    if (!confirm('認証情報を削除しますか？環境変数のフォールバックが使用されます。')) return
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

function GCPCredentialForm({
  onSubmit,
  isSaving,
  error,
}: {
  onSubmit: (data: Record<string, unknown>) => void
  isSaving: boolean
  error: string | null
}) {
  const [saKeyJson, setSaKeyJson] = useState('')
  const [gcpOrgId, setGcpOrgId] = useState('')
  const [projectId, setProjectId] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      type: 'gcp',
      serviceAccountKeyJson: saKeyJson,
      organizationId: gcpOrgId || null,
      projectId: projectId || null,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          サービスアカウントキー JSON <span className="text-red-500">*</span>
        </label>
        <textarea
          required
          value={saKeyJson}
          onChange={(e) => setSaKeyJson(e.target.value)}
          placeholder='{"type":"service_account","project_id":"...","private_key":"...",...}'
          rows={6}
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Organization ID
          </label>
          <input
            type="text"
            value={gcpOrgId}
            onChange={(e) => setGcpOrgId(e.target.value)}
            placeholder="123456789"
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          />
          <p className="text-xs text-gray-400 mt-0.5">組織全体をスキャン</p>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Project ID
          </label>
          <input
            type="text"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            placeholder="my-project-id"
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          />
          <p className="text-xs text-gray-400 mt-0.5">単一プロジェクトをスキャン</p>
        </div>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="submit"
          disabled={isSaving}
          className="px-4 py-1.5 text-xs rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
        >
          {isSaving ? '保存中...' : '保存する'}
        </button>
      </div>
    </form>
  )
}

function GitHubCredentialForm({
  onSubmit,
  isSaving,
  error,
}: {
  onSubmit: (data: Record<string, unknown>) => void
  isSaving: boolean
  error: string | null
}) {
  const [appId, setAppId] = useState('')
  const [privateKey, setPrivateKey] = useState('')
  const [installationId, setInstallationId] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      type: 'github',
      appId,
      privateKey,
      installationId: Number(installationId),
      method: 'private_key',
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          App ID <span className="text-red-500">*</span>
        </label>
        <input
          required
          type="text"
          value={appId}
          onChange={(e) => setAppId(e.target.value)}
          placeholder="123456"
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Private Key <span className="text-red-500">*</span>
        </label>
        <textarea
          required
          value={privateKey}
          onChange={(e) => setPrivateKey(e.target.value)}
          placeholder="-----BEGIN RSA PRIVATE KEY-----&#10;...&#10;-----END RSA PRIVATE KEY-----"
          rows={4}
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Installation ID <span className="text-red-500">*</span>
        </label>
        <input
          required
          type="number"
          value={installationId}
          onChange={(e) => setInstallationId(e.target.value)}
          placeholder="12345678"
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
        />
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="submit"
          disabled={isSaving}
          className="px-4 py-1.5 text-xs rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
        >
          {isSaving ? '保存中...' : '保存する'}
        </button>
      </div>
    </form>
  )
}
