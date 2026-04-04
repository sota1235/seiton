'use client'

import { useRef, useEffect, useCallback, useState } from 'react'
import { X } from 'lucide-react'
import { GCPCredentialForm, GitHubCredentialForm } from './credential-forms'

type CreateIntegrationDialogProps = {
  open: boolean
  onClose: () => void
  integrationType: 'github' | 'gcp'
  onCreated: () => void
}

const defaultDisplayNames: Record<string, string> = {
  github: 'GitHub',
  gcp: 'Google Cloud',
}

export function CreateIntegrationDialog({
  open,
  onClose,
  integrationType,
  onCreated,
}: CreateIntegrationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [displayName, setDisplayName] = useState(defaultDisplayNames[integrationType] ?? '')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setDisplayName(defaultDisplayNames[integrationType] ?? '')
    setError(null)
  }, [integrationType, open])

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

  async function handleSubmit(credentialData: Record<string, unknown>) {
    setIsSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: integrationType,
          displayName: displayName.trim() || defaultDisplayNames[integrationType],
          config: {},
          credential: credentialData,
        }),
      })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        setError(typeof data.error === 'string' ? data.error : '作成に失敗しました')
        return
      }
      onCreated()
      onClose()
    } catch {
      setError('作成に失敗しました')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-lg p-0">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">
          {defaultDisplayNames[integrationType]} を接続
        </h3>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            表示名
          </label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={defaultDisplayNames[integrationType]}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          />
        </div>

        {integrationType === 'gcp' && (
          <GCPCredentialForm
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
            submitLabel="作成する"
          />
        )}
        {integrationType === 'github' && (
          <GitHubCredentialForm
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
            submitLabel="作成する"
          />
        )}
      </div>
    </dialog>
  )
}
