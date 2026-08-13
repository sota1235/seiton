'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { X, Loader2, Trash2, Plus } from 'lucide-react'
import type { ServiceSettingsService } from './service-settings-view'

const API_BASE = '/api/settings/services'

type ServiceDetailDialogProps = {
  service: ServiceSettingsService | null
  onClose: () => void
  onUpdated: () => void
  canManage: boolean
}

type TypeSectionProps = {
  label: string
  types: { id: string; name: string; isPreset: boolean }[]
  canManage: boolean
  onAdd: (name: string) => Promise<void>
  onDelete: (typeId: string) => Promise<void>
}

/** キータイプ / ロケーションタイプ共通のタイプ管理セクション */
function TypeSection({ label, types, canManage, onAdd, onDelete }: TypeSectionProps) {
  const [newTypeName, setNewTypeName] = useState('')
  const [adding, setAdding] = useState(false)
  const [deletingType, setDeletingType] = useState<string | null>(null)

  const presetTypes = types.filter((t) => t.isPreset)
  const customTypes = types.filter((t) => !t.isPreset)

  async function handleAdd() {
    if (!newTypeName.trim()) return
    setAdding(true)
    try {
      await onAdd(newTypeName.trim())
      setNewTypeName('')
    } finally {
      setAdding(false)
    }
  }

  async function handleDelete(typeId: string) {
    setDeletingType(typeId)
    try {
      await onDelete(typeId)
    } finally {
      setDeletingType(null)
    }
  }

  return (
    <div>
      <h4 className="text-xs font-semibold text-gray-500 uppercase mb-2">{label}</h4>

      {presetTypes.length > 0 && (
        <div className="border rounded-md divide-y mb-3">
          {presetTypes.map((t) => (
            <div key={t.id} className="flex items-center justify-between px-3 py-2">
              <span className="text-sm text-gray-700">{t.name}</span>
              <span className="text-xs text-gray-400">プリセット</span>
            </div>
          ))}
        </div>
      )}

      {customTypes.length > 0 && (
        <div className="border rounded-md divide-y mb-3">
          {customTypes.map((t) => (
            <div key={t.id} className="flex items-center justify-between px-3 py-2">
              <span className="text-sm text-gray-700">{t.name}</span>
              {canManage && (
                <button
                  onClick={() => handleDelete(t.id)}
                  disabled={deletingType === t.id}
                  className="text-gray-400 hover:text-red-600 disabled:opacity-50 transition-colors"
                >
                  {deletingType === t.id ? (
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

      {presetTypes.length === 0 && customTypes.length === 0 && !canManage && (
        <p className="text-sm text-gray-400 mb-3">{label}はまだ登録されていません。</p>
      )}

      {canManage && (
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={newTypeName}
            onChange={(e) => setNewTypeName(e.target.value)}
            placeholder={`${label}名を入力...`}
            className="flex-1 text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newTypeName.trim()) {
                e.preventDefault()
                handleAdd()
              }
            }}
          />
          <button
            onClick={handleAdd}
            disabled={adding || !newTypeName.trim()}
            className="flex items-center gap-1 text-sm px-3 py-1.5 rounded-md bg-gray-900 text-white hover:bg-gray-700 disabled:opacity-50 transition-colors"
          >
            {adding ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )}
            追加
          </button>
        </div>
      )}
    </div>
  )
}

export function ServiceDetailDialog({ service, onClose, onUpdated, canManage }: ServiceDetailDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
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
    setError(null)
    setDeactivating(false)
    setDeleting(false)
    onClose()
  }

  async function addType(segment: 'key-types' | 'location-types', name: string) {
    if (!service) return
    setError(null)
    const res = await fetch(`${API_BASE}/${service.id}/${segment}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    if (res.ok) {
      await onUpdated()
    } else {
      const data = await res.json()
      setError(data.error ?? '追加に失敗しました。')
    }
  }

  async function deleteType(segment: 'key-types' | 'location-types', typeId: string) {
    if (!service) return
    setError(null)
    const res = await fetch(`${API_BASE}/${service.id}/${segment}/${typeId}`, {
      method: 'DELETE',
    })
    if (res.ok) {
      await onUpdated()
    } else {
      const data = await res.json()
      setError(data.error ?? '削除に失敗しました。')
    }
  }

  async function handleDeactivate() {
    if (!service) return
    setDeactivating(true)
    setError(null)
    try {
      const res = await fetch(`${API_BASE}/deactivate-preset`, {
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
      const res = await fetch(`${API_BASE}/${service.id}`, {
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

      <div className="p-5 space-y-6">
        {error && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {error}
          </div>
        )}

        <TypeSection
          label="キータイプ"
          types={service.keyTypes}
          canManage={canManage}
          onAdd={(name) => addType('key-types', name)}
          onDelete={(typeId) => deleteType('key-types', typeId)}
        />

        <TypeSection
          label="ロケーションタイプ"
          types={service.locationTypes}
          canManage={canManage}
          onAdd={(name) => addType('location-types', name)}
          onDelete={(typeId) => deleteType('location-types', typeId)}
        />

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
              使用中の Credential / Location がある場合は{service.isPreset ? '無効化' : '削除'}できません
            </p>
          </div>
        )}
      </div>
    </dialog>
  )
}
