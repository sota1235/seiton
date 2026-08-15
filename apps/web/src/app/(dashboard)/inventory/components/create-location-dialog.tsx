'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { Loader2, X } from 'lucide-react'
import { usePermission } from '@/components/auth/permission-provider'
import { ServiceTypeSelect } from '@/components/service-type-select'
import { useLocationOptions } from '@/hooks/use-service-options'
import { useAdminSelection } from '@/hooks/use-organization-users'
import type { SubmitResult } from '@/lib/api-error'
import { AdminSelectField } from './admin-select-field'

export type CreateLocationFormData = {
  identifier: string
  serviceId: string
  typeId: string
  note: string
  /** 未確定（ユーザー一覧の取得前・取得失敗）の場合は undefined。送信時は省略され作成者が管理者になる */
  adminUserIds: string[] | undefined
}

export type CreateLocationDialogProps = {
  open: boolean
  onClose: () => void
  /** 失敗時は入力を保持し、返されたメッセージをダイアログ内に表示する */
  onSubmit: (data: CreateLocationFormData) => Promise<SubmitResult>
  isSubmitting: boolean
}

export function CreateLocationDialog({ open, onClose, onSubmit, isSubmitting }: CreateLocationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const { can } = usePermission()
  const [identifier, setIdentifier] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [typeId, setTypeId] = useState('')
  const [note, setNote] = useState('')
  const { services, reload: reloadOptions } = useLocationOptions(open)
  const { users, currentUserId, adminUserIds, setAdminUserIds, usersError } = useAdminSelection(open)
  const [submitError, setSubmitError] = useState<string | null>(null)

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
    onClose()
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitError(null)
    const result = await onSubmit({ identifier, serviceId, typeId, note, adminUserIds })
    if (!result.ok) {
      // 失敗時は入力を保持したまま、サーバーが返した理由をそのまま表示する
      setSubmitError(result.error)
      return
    }
    setIdentifier('')
    setServiceId('')
    setTypeId('')
    setNote('')
  }

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-md">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">Location を手動追加</h3>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-600 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        {submitError && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {submitError}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            識別子 <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            maxLength={500}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: ghp_****abcd"
          />
        </div>

        <ServiceTypeSelect
          services={services}
          serviceId={serviceId}
          typeId={typeId}
          onChange={(svc, type) => {
            setServiceId(svc)
            setTypeId(type)
          }}
          canCreate={can('settings', 'create')}
          createServicePath="/api/settings/services"
          createTypePath={(svc) => `/api/settings/services/${svc}/location-types`}
          onOptionsReload={reloadOptions}
          typeLabel="タイプ"
        />

        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Note</label>
          <textarea
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 resize-none"
            rows={3}
            placeholder="メモ（任意）"
          />
        </div>

        <AdminSelectField
          users={users}
          currentUserId={currentUserId}
          selectedUserIds={adminUserIds ?? []}
          onChange={setAdminUserIds}
          error={usersError}
        />

        <div className="flex items-center gap-2 justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={isSubmitting || !identifier.trim() || !serviceId || !typeId}
            className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            {isSubmitting ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                追加中...
              </span>
            ) : (
              '追加する'
            )}
          </button>
        </div>
      </form>
    </dialog>
  )
}
