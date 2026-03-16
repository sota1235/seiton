'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { X, Loader2, Trash2, Plus } from 'lucide-react'

type KeyTypeInfo = {
  id: string
  name: string
  isPreset: boolean
}

type ServiceInfo = {
  id: string
  name: string
  iconUrl: string | null
  isPreset: boolean
  isActive: boolean
  keyTypes: KeyTypeInfo[]
}

type ServiceDetailDialogProps = {
  service: ServiceInfo | null
  onClose: () => void
  onUpdated: () => void
  canManage: boolean
}

export function ServiceDetailDialog({ service, onClose, onUpdated, canManage }: ServiceDetailDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [newKeyTypeName, setNewKeyTypeName] = useState('')
  const [addingKeyType, setAddingKeyType] = useState(false)
  const [deletingKeyType, setDeletingKeyType] = useState<string | null>(null)
  const [deactivating, setDeactivating] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const open = service !== null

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
    handleClose()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  function handleClose() {
    setNewKeyTypeName('')
    setError(null)
    setAddingKeyType(false)
    setDeletingKeyType(null)
    setDeactivating(false)
    setDeleting(false)
    onClose()
  }

  async function handleAddKeyType() {
    if (!service || !newKeyTypeName.trim()) return
    setAddingKeyType(true)
    setError(null)
    try {
      const res = await fetch(`/api/settings/services/${service.id}/key-types`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newKeyTypeName.trim() }),
      })
      if (res.ok) {
        setNewKeyTypeName('')
        await onUpdated()
      } else {
        const data = await res.json()
        setError(data.error ?? '追加に失敗しました。')
      }
    } finally {
      setAddingKeyType(false)
    }
  }

  async function handleDeleteKeyType(keyTypeId: string) {
    if (!service) return
    setDeletingKeyType(keyTypeId)
    setError(null)
    try {
      const res = await fetch(`/api/settings/services/${service.id}/key-types/${keyTypeId}`, {
        method: 'DELETE',
      })
      if (res.ok) {
        await onUpdated()
      } else {
        const data = await res.json()
        setError(data.error ?? '削除に失敗しました。')
      }
    } finally {
      setDeletingKeyType(null)
    }
  }

  async function handleDeactivate() {
    if (!service) return
    setDeactivating(true)
    setError(null)
    try {
      const res = await fetch('/api/settings/services/deactivate-preset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceId: service.id }),
      })
      if (res.ok) {
        handleClose()
        await onUpdated()
      } else {
        const data = await res.json()
        setError(data.error ?? '無効化に失敗しました。')
      }
    } finally {
      setDeactivating(false)
    }
  }

  async function handleDeleteService() {
    if (!service) return
    setDeleting(true)
    setError(null)
    try {
      const res = await fetch(`/api/settings/services/${service.id}`, {
        method: 'DELETE',
      })
      if (res.ok) {
        handleClose()
        await onUpdated()
      } else {
        const data = await res.json()
        setError(data.error ?? '削除に失敗しました。')
      }
    } finally {
      setDeleting(false)
    }
  }

  if (!service) {
    return <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-lg" />
  }

  const presetKeyTypes = service.keyTypes.filter((kt) => kt.isPreset)
  const customKeyTypes = service.keyTypes.filter((kt) => !kt.isPreset)

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-lg">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">{service.name}</h3>
        <button
          onClick={handleClose}
          className="text-gray-400 hover:text-gray-600 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-5">
        {error && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {error}
          </div>
        )}

        {/* Preset key types */}
        {presetKeyTypes.length > 0 && (
          <div>
            <h4 className="text-xs font-semibold text-gray-500 uppercase mb-2">
              プリセットキータイプ（編集・削除不可）
            </h4>
            <div className="border rounded-md divide-y">
              {presetKeyTypes.map((kt) => (
                <div key={kt.id} className="px-3 py-2 text-sm text-gray-700">
                  {kt.name}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Custom key types */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-xs font-semibold text-gray-500 uppercase">カスタムキータイプ</h4>
          </div>
          {customKeyTypes.length > 0 && (
            <div className="border rounded-md divide-y mb-3">
              {customKeyTypes.map((kt) => (
                <div key={kt.id} className="flex items-center justify-between px-3 py-2">
                  <span className="text-sm text-gray-700">{kt.name}</span>
                  {canManage && (
                    <button
                      onClick={() => handleDeleteKeyType(kt.id)}
                      disabled={deletingKeyType === kt.id}
                      className="text-gray-400 hover:text-red-600 disabled:opacity-50 transition-colors"
                    >
                      {deletingKeyType === kt.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {canManage && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newKeyTypeName}
                onChange={(e) => setNewKeyTypeName(e.target.value)}
                placeholder="キータイプ名を入力..."
                className="flex-1 text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newKeyTypeName.trim()) {
                    handleAddKeyType()
                  }
                }}
              />
              <button
                onClick={handleAddKeyType}
                disabled={addingKeyType || !newKeyTypeName.trim()}
                className="flex items-center gap-1 text-sm px-3 py-1.5 rounded-md bg-gray-900 text-white hover:bg-gray-700 disabled:opacity-50 transition-colors"
              >
                {addingKeyType ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                追加
              </button>
            </div>
          )}
        </div>

        {/* Danger zone */}
        {canManage && (
          <div className="border-t pt-4">
            {service.isPreset ? (
              <button
                onClick={handleDeactivate}
                disabled={deactivating}
                className="w-full text-sm py-2 px-4 rounded-md border border-red-300 text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
              >
                {deactivating ? (
                  <span className="flex items-center justify-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    無効化中...
                  </span>
                ) : (
                  'プリセットを無効化'
                )}
              </button>
            ) : (
              <button
                onClick={handleDeleteService}
                disabled={deleting}
                className="w-full text-sm py-2 px-4 rounded-md border border-red-300 text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
              >
                {deleting ? (
                  <span className="flex items-center justify-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    削除中...
                  </span>
                ) : (
                  'サービスを削除'
                )}
              </button>
            )}
            <p className="text-xs text-gray-400 mt-1.5 text-center">
              使用中の Credential がある場合は{service.isPreset ? '無効化' : '削除'}できません
            </p>
          </div>
        )}
      </div>
    </dialog>
  )
}
