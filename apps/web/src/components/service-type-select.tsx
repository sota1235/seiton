'use client'

import { useId, useState } from 'react'
import { Plus } from 'lucide-react'
import { ErrorBanner } from './error-banner'
import { Button } from './ui/button'
import { Field, Input, Select } from './ui/field'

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
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={creatingKind === 'service' ? '新しいサービス名...' : `新しい${typeLabel}名...`}
          maxLength={100}
          autoFocus
          className="min-w-0 grow basis-full"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              handleCreate()
            }
          }}
        />
        <Button icon={<Plus />} onClick={handleCreate} busy={creating} disabled={!newName.trim()}>
          {creatingKind === 'service' ? 'サービスを追加' : `${typeLabel}を追加`}
        </Button>
        <Button variant="ghost" onClick={cancelCreating}>
          キャンセル
        </Button>
      </div>
    )
  }

  return (
    <>
      <Field htmlFor={serviceSelectId} label="サービス" required>
        <Select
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
        >
          <option value="">選択してください</option>
          {services.map((svc) => (
            <option key={svc.id} value={svc.id}>
              {svc.name}
            </option>
          ))}
          {canCreate && <option value={CREATE_SENTINEL}>+ 新しいサービスを追加</option>}
        </Select>
        {creatingKind === 'service' && renderCreateRow()}
        {services.length === 0 && !canCreate && (
          <p className="text-xs text-muted-foreground">
            利用可能なサービスがありません。管理者に Settings でサービスの有効化・追加を依頼してください。
          </p>
        )}
      </Field>

      <Field htmlFor={typeSelectId} label={typeLabel} required>
        <Select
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
        >
          <option value="">選択してください</option>
          {typeOptions.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
          {canCreate && serviceId && <option value={CREATE_SENTINEL}>+ 新しい{typeLabel}を追加</option>}
        </Select>
        {creatingKind === 'type' && renderCreateRow()}
      </Field>

      {error && <ErrorBanner className="sm:col-span-2" message={error} />}
    </>
  )
}
