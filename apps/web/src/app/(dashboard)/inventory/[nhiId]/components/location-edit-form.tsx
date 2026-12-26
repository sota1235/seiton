'use client'

import { useState } from 'react'
import { usePermission } from '@/components/auth/permission-provider'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { ServiceTypeSelect } from '@/components/service-type-select'
import { useLocationOptions } from '@/hooks/use-service-options'

export type LocationEditFormData = {
  identifier: string
  serviceId: string
  typeId: string
  note: string
}

/** 成功時は null、失敗時は表示するエラーメッセージを返す */
export type LocationEditSubmitResult = string | null

export type LocationEditFormProps = {
  initialData: LocationEditFormData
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
  initialServiceName,
  initialTypeName,
  onSubmit,
  onCancel,
  isSubmitting,
}: LocationEditFormProps) {
  const { can } = usePermission()
  const [form, setForm] = useState<LocationEditFormData>(initialData)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const { services, reload: reloadOptions } = useLocationOptions(true)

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
    <form onSubmit={handleSubmit} className="border rounded-lg p-5 bg-white space-y-4">
      <h3 className="text-sm font-semibold text-gray-900">Location 編集</h3>

      {submitError && <ErrorBanner message={submitError} />}

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1" htmlFor="location-identifier">
          識別子 <span className="text-red-500">*</span>
        </label>
        <input
          id="location-identifier"
          type="text"
          required
          maxLength={500}
          value={form.identifier}
          onChange={(e) => setForm((f) => ({ ...f, identifier: e.target.value }))}
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          placeholder="例: ghp_****abcd"
        />
      </div>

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

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1" htmlFor="location-note">
          Note
        </label>
        <textarea
          id="location-note"
          maxLength={1000}
          value={form.note}
          onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 resize-none"
          rows={3}
          placeholder="メモ（任意）"
        />
      </div>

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
