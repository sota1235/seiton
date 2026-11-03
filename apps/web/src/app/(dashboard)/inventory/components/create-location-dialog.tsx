'use client'

import { useState } from 'react'
import { usePermission } from '@/components/auth/permission-provider'
import { ServiceTypeSelect } from '@/components/service-type-select'
import { useLocationOptions } from '@/hooks/use-service-options'
import { useAdminSelection } from '@/hooks/use-organization-users'
import type { SubmitResult } from '@/lib/api-error'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { DocsLink } from '@/components/docs-link'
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
  const { can } = usePermission()
  const [identifier, setIdentifier] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [typeId, setTypeId] = useState('')
  const [note, setNote] = useState('')
  const { services, reload: reloadOptions } = useLocationOptions(open)
  const { users, currentUserId, adminUserIds, setAdminUserIds, usersError } = useAdminSelection(open)
  const [submitError, setSubmitError] = useState<string | null>(null)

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
    <Dialog open={open} onClose={onClose} title="Location を手動追加" className="max-w-md">

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <DocsLink slug="inventory/manual-registration" label="手動登録の手順を見る" />

        {submitError && <ErrorBanner message={submitError} />}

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

        <FormFooter
          onCancel={onClose}
          submitLabel="追加する"
          busyLabel="追加中..."
          isSubmitting={isSubmitting}
          disabled={!identifier.trim() || !serviceId || !typeId}
          className="pt-2"
        />
      </form>
    </Dialog>
  )
}
