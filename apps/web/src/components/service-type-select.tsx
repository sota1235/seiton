'use client'

import { useId, useState } from 'react'
import { Loader2, Plus } from 'lucide-react'

export type ServiceTypeOption = {
  id: string
  name: string
  types: { id: string; name: string }[]
}

const CREATE_SENTINEL = '__create__'

export type ServiceTypeSelectProps = {
  services: ServiceTypeOption[]
  serviceId: string
  typeId: string
  onChange: (serviceId: string, typeId: string) => void
  /** settings:create 権限がある場合のみインライン作成 UI を表示する */
  canCreate: boolean
  /** カスタムサービス作成 API（POST { name }） */
  createServicePath: string
  /** カスタムタイプ作成 API（POST { name }） */
  createTypePath: (serviceId: string) => string
  /** インライン作成後に選択肢を再取得する */
  onOptionsReload: () => Promise<void>
  typeLabel: string
}

/**
 * サービス → タイプのカスケード選択。
 * 権限があれば select から「+ 新しいサービス / タイプを追加」で即時作成できる。
 */
export function ServiceTypeSelect({
  services,
  serviceId,
  typeId,
  onChange,
  canCreate,
  createServicePath,
  createTypePath,
  onOptionsReload,
  typeLabel,
}: ServiceTypeSelectProps) {
  const [creatingKind, setCreatingKind] = useState<'service' | 'type' | null>(null)
  const [newName, setNewName] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 同一ページに複数のダイアログが存在しても id が衝突しないようにする
  const serviceSelectId = useId()
  const typeSelectId = useId()

  const selectedService = services.find((s) => s.id === serviceId)
  const typeOptions = selectedService?.types ?? []

  function startCreating(kind: 'service' | 'type') {
    setCreatingKind(kind)
    setNewName('')
    setError(null)
  }

  function cancelCreating() {
    setCreatingKind(null)
    setNewName('')
    setError(null)
  }

  async function handleCreate() {
    if (!creatingKind || !newName.trim()) return
    setCreating(true)
    setError(null)
    try {
      const path = creatingKind === 'service' ? createServicePath : createTypePath(serviceId)
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(typeof data.error === 'string' ? data.error : '作成に失敗しました。')
        return
      }
      // credential 側は service / keyType、location 側は service / type で返る
      const createdId: string | undefined =
        data.service?.id ?? data.type?.id ?? data.keyType?.id
      await onOptionsReload()
      if (createdId) {
        if (creatingKind === 'service') {
          onChange(createdId, '')
        } else {
          onChange(serviceId, createdId)
        }
      }
      cancelCreating()
    } catch (err) {
      // 通信エラー等。unhandled rejection にせず、入力を保持したままエラーを表示する
      console.error(err)
      setError('作成に失敗しました。通信環境を確認して再度お試しください。')
    } finally {
      setCreating(false)
    }
  }

  function renderCreateRow() {
    return (
      <div className="mt-1.5 flex items-center gap-1.5">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={creatingKind === 'service' ? '新しいサービス名...' : `新しい${typeLabel}名...`}
          maxLength={100}
          autoFocus
          className="flex-1 min-w-0 text-sm border rounded-md px-2.5 py-1.5 bg-white text-gray-700"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              handleCreate()
            }
          }}
        />
        <button
          type="button"
          onClick={handleCreate}
          disabled={creating || !newName.trim()}
          className="flex items-center gap-1 text-sm px-2.5 py-1.5 rounded-md bg-gray-900 text-white hover:bg-gray-700 disabled:opacity-50 transition-colors shrink-0"
        >
          {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          追加
        </button>
        <button
          type="button"
          onClick={cancelCreating}
          className="text-sm px-2 py-1.5 text-gray-500 hover:text-gray-700 transition-colors shrink-0"
        >
          取消
        </button>
      </div>
    )
  }

  return (
    <>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1" htmlFor={serviceSelectId}>
          サービス <span className="text-red-500">*</span>
        </label>
        <select
          id={serviceSelectId}
          required
          value={creatingKind === 'service' ? CREATE_SENTINEL : serviceId}
          onChange={(e) => {
            if (e.target.value === CREATE_SENTINEL) {
              startCreating('service')
            } else {
              cancelCreating()
              onChange(e.target.value, '')
            }
          }}
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
        >
          <option value="">選択してください</option>
          {services.map((svc) => (
            <option key={svc.id} value={svc.id}>
              {svc.name}
            </option>
          ))}
          {canCreate && <option value={CREATE_SENTINEL}>+ 新しいサービスを追加</option>}
        </select>
        {creatingKind === 'service' && renderCreateRow()}
        {services.length === 0 && !canCreate && (
          <p className="mt-1.5 text-xs text-gray-500">
            利用可能なサービスがありません。管理者に Settings でサービスの有効化・追加を依頼してください。
          </p>
        )}
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1" htmlFor={typeSelectId}>
          {typeLabel} <span className="text-red-500">*</span>
        </label>
        <select
          id={typeSelectId}
          required
          value={creatingKind === 'type' ? CREATE_SENTINEL : typeId}
          onChange={(e) => {
            if (e.target.value === CREATE_SENTINEL) {
              startCreating('type')
            } else {
              cancelCreating()
              onChange(serviceId, e.target.value)
            }
          }}
          disabled={!serviceId}
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 disabled:bg-gray-50"
        >
          <option value="">選択してください</option>
          {typeOptions.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
          {canCreate && serviceId && <option value={CREATE_SENTINEL}>+ 新しい{typeLabel}を追加</option>}
        </select>
        {creatingKind === 'type' && renderCreateRow()}
      </div>

      {error && (
        <div className="col-span-2 text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {error}
        </div>
      )}
    </>
  )
}
