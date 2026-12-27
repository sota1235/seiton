'use client'

import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { ServiceIcon } from '@/components/icons'
import { Button, IconButton } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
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

  // プリセット由来のタイプは消せないため、先にまとめて並べる
  const sortedTypes = [...types.filter((t) => t.isPreset), ...types.filter((t) => !t.isPreset)]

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
      <h4 className="mb-2 text-sm font-semibold">{label}</h4>

      {sortedTypes.length > 0 ? (
        <ul className="mb-3 divide-y rounded-md border">
          {sortedTypes.map((t) => (
            <li key={t.id} className="flex min-h-10 items-center justify-between gap-2 py-1 pl-3 pr-2">
              <span className="min-w-0 text-sm [overflow-wrap:anywhere]">{t.name}</span>
              {t.isPreset ? (
                <span className="pr-1 text-xs text-muted-foreground">プリセット</span>
              ) : (
                canManage && (
                  <IconButton
                    label={`${t.name} を削除する`}
                    icon={<Trash2 />}
                    onClick={() => handleDelete(t.id)}
                    disabled={deletingType === t.id}
                  />
                )
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-3 text-sm text-muted-foreground">{label}はまだ登録されていません。</p>
      )}

      {canManage && (
        <div className="flex items-center gap-2">
          <Input
            type="text"
            value={newTypeName}
            onChange={(e) => setNewTypeName(e.target.value)}
            placeholder={`${label}名を入力...`}
            aria-label={`${label}名`}
            onKeyDown={(e) => {
              // 変換を確定する Enter では追加しない
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && newTypeName.trim()) {
                e.preventDefault()
                handleAdd()
              }
            }}
          />
          <Button icon={<Plus />} onClick={handleAdd} busy={adding} disabled={!newTypeName.trim()}>
            追加する
          </Button>
        </div>
      )}
    </div>
  )
}

export function ServiceDetailDialog({ service, onClose, onUpdated, canManage }: ServiceDetailDialogProps) {
  const [deactivating, setDeactivating] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const open = service !== null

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

  // service 未選択のうちは中身なしで開閉だけ同期させる
  if (!service) {
    return <Dialog open={open} onClose={handleClose} className="max-w-lg" />
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={
        <span className="inline-flex items-center gap-2">
          <ServiceIcon serviceName={service.name} />
          {service.name}
        </span>
      }
      className="max-w-lg"
    >
      <div className="p-5 space-y-6">
        {error && <ErrorBanner message={error} />}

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

        {canManage && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <p className="text-xs text-muted-foreground">
              使用中の Credential / Location がある場合は{service.isPreset ? '無効化' : '削除'}できません
            </p>
            {service.isPreset ? (
              <Button
                variant="danger"
                className="ml-auto"
                onClick={handleDeactivate}
                busy={deactivating}
                busyLabel="無効化中..."
              >
                サービスを無効化する
              </Button>
            ) : (
              <Button
                variant="danger"
                className="ml-auto"
                onClick={handleDeleteService}
                busy={deleting}
                busyLabel="削除中..."
              >
                サービスを削除する
              </Button>
            )}
          </div>
        )}
      </div>
    </Dialog>
  )
}
