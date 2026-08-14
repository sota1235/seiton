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

export type LocationEditFormProps = {
  initialData: LocationEditFormData
  /** 成功時に true を返す。false の場合は入力を保持してエラーを表示する */
  onSubmit: (data: LocationEditFormData) => Promise<boolean>
  onCancel: () => void
  isSubmitting: boolean
}

export function LocationEditForm({
  initialData,
  onSubmit,
  onCancel,
  isSubmitting,
}: LocationEditFormProps) {
  const { can } = usePermission()
  const [form, setForm] = useState<LocationEditFormData>(initialData)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const { services, reload: reloadOptions } = useLocationOptions(true)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitError(null)
    const ok = await onSubmit(form)
    if (!ok) {
      // 失敗時は入力を保持したままエラーを表示する
      setSubmitError('保存に失敗しました。同じサービス・識別子の Location が既に登録されていないか確認してください。')
    }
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
        services={services}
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
