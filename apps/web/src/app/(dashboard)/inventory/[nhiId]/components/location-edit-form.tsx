'use client'

import { useState } from 'react'
import { LOCATION_NAME_MAX_LENGTH } from '@seiton/shared'
import { usePermission } from '@/components/auth/permission-provider'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { Field, Input, Textarea } from '@/components/ui/field'
import { ServiceTypeSelect } from '@/components/service-type-select'
import { useLocationOptions } from '@/hooks/use-service-options'

export type LocationEditFormData = {
  name: string
  identifier: string
  serviceId: string
  typeId: string
  note: string
}

/** 成功時は null、失敗時は表示するエラーメッセージを返す */
export type LocationEditSubmitResult = string | null

export type LocationEditFormProps = {
  initialData: LocationEditFormData
  /** スキャナ由来・システム管理の Location。名前だけを編集できる */
  nameOnly?: boolean
  /** 選択肢の読み込み前に表示する現在のサービス名 */
  initialServiceName: string
  /** 選択肢の読み込み前に表示する現在のタイプ名 */
  initialTypeName: string
  /** 失敗時は入力を保持したまま、返されたメッセージを表示する */
  onSubmit: (data: LocationEditFormData) => Promise<LocationEditSubmitResult>
  onCancel: () => void
  isSubmitting: boolean
}

export function LocationEditForm({
  initialData,
  nameOnly = false,
  initialServiceName,
  initialTypeName,
  onSubmit,
  onCancel,
  isSubmitting,
}: LocationEditFormProps) {
  const { can } = usePermission()
  const [form, setForm] = useState<LocationEditFormData>(initialData)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const { services, reload: reloadOptions } = useLocationOptions(!nameOnly)

  // 選択肢の取得が終わるまで（あるいはサービスが無効化されている場合）、現在の
  // サービス / タイプに対応する option が無いと select の選択が外れて見え、
  // required 属性により保存自体ができなくなる。現在値を選択肢として補う
  const serviceOptions = services.some((s) => s.id === form.serviceId)
    ? services
    : [
        { id: initialData.serviceId, name: initialServiceName, types: [{ id: initialData.typeId, name: initialTypeName }] },
        ...services,
      ]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitError(null)
    const error = await onSubmit(form)
    // 失敗時は入力を保持したまま、原因（重複・権限・スキャナ由来等）を表示する
    if (error) setSubmitError(error)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-lg border bg-background p-5">
      <h3 className="text-sm font-semibold">Location を編集</h3>

      {submitError && <ErrorBanner message={submitError} />}

      <Field htmlFor="location-name" label="名前">
        <Input
          id="location-name"
          type="text"
          maxLength={LOCATION_NAME_MAX_LENGTH}
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          placeholder="例: 本番デプロイ用の AWS キー"
        />
      </Field>

      {!nameOnly && (
        <>
          <Field htmlFor="location-identifier" label="識別子" required>
            <Input
              id="location-identifier"
              type="text"
              required
              maxLength={500}
              value={form.identifier}
              onChange={(e) => setForm((f) => ({ ...f, identifier: e.target.value }))}
              placeholder="例: ghp_****abcd"
            />
          </Field>

          <ServiceTypeSelect
            services={serviceOptions}
            serviceId={form.serviceId}
            typeId={form.typeId}
            onChange={(serviceId, typeId) => setForm((f) => ({ ...f, serviceId, typeId }))}
            canCreate={can('settings', 'create')}
            createServicePath="/api/settings/services"
            createTypePath={(svc) => `/api/settings/services/${svc}/location-types`}
            onOptionsReload={reloadOptions}
            typeLabel="タイプ"
          />

          <Field htmlFor="location-note" label="Note">
            <Textarea
              id="location-note"
              maxLength={1000}
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              rows={3}
              placeholder="メモ（任意）"
            />
          </Field>
        </>
      )}

      <FormFooter
        onCancel={onCancel}
        submitLabel="保存する"
        busyLabel="保存中..."
        isSubmitting={isSubmitting}
        disabled={!form.identifier.trim() || !form.serviceId || !form.typeId}
        className="pt-2"
      />
    </form>
  )
}
