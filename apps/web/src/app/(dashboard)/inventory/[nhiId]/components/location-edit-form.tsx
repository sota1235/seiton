'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { usePermission } from '@/components/auth/permission-provider'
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

      {submitError && (
        <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {submitError}
        </div>
      )}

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

      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
        >
          キャンセル
        </button>
        <button
          type="submit"
          disabled={isSubmitting || !form.identifier.trim() || !form.serviceId || !form.typeId}
          className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
        >
          {isSubmitting ? (
            <span className="flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              保存中...
            </span>
          ) : (
            '保存する'
          )}
        </button>
      </div>
    </form>
  )
}
