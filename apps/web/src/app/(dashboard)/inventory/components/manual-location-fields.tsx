'use client'

import { useState } from 'react'
import { usePermission } from '@/components/auth/permission-provider'
import { ServiceTypeSelect } from '@/components/service-type-select'
import { useLocationOptions } from '@/hooks/use-service-options'
import { useAdminSelection } from '@/hooks/use-organization-users'
import { AdminSelectField } from './admin-select-field'

export type ManualLocationFormData = {
  identifier: string
  serviceId: string
  typeId: string
  note: string
  /** 未確定（ユーザー一覧の取得前・取得失敗）の場合は undefined。送信時は省略され作成者が管理者になる */
  adminUserIds: string[] | undefined
}

/**
 * Location を手動登録するフォームの入力状態。
 * ダイアログ側で持つことで、タブ切り替えなどでフォームが外れても入力を保持できる。
 * サービス / タイプの選択肢と管理者候補は `open` に連動して取得する。
 */
export function useManualLocationForm(open: boolean) {
  const [identifier, setIdentifier] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [typeId, setTypeId] = useState('')
  const [note, setNote] = useState('')
  const { services, reload: reloadOptions } = useLocationOptions(open)
  const admins = useAdminSelection(open)

  const values: ManualLocationFormData = {
    identifier,
    serviceId,
    typeId,
    note,
    adminUserIds: admins.adminUserIds,
  }

  return {
    values,
    /** 必須項目（識別子・サービス・タイプ）が揃っているか */
    isComplete: identifier.trim() !== '' && serviceId !== '' && typeId !== '',
    /** 入力欄を空に戻す（管理者の選択は保持する） */
    reset() {
      setIdentifier('')
      setServiceId('')
      setTypeId('')
      setNote('')
    },
    fields: {
      identifier,
      setIdentifier,
      serviceId,
      typeId,
      setServiceType(svc: string, type: string) {
        setServiceId(svc)
        setTypeId(type)
      },
      note,
      setNote,
      services,
      reloadOptions,
      admins,
    },
  }
}

export type ManualLocationForm = ReturnType<typeof useManualLocationForm>

/** Location 手動登録の入力欄（識別子・サービス / タイプ・Note・管理者） */
export function ManualLocationFields({ form }: { form: ManualLocationForm }) {
  const { can } = usePermission()
  const f = form.fields

  return (
    <>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          識別子 <span className="text-red-500">*</span>
        </label>
        <input
          type="text"
          required
          maxLength={500}
          value={f.identifier}
          onChange={(e) => f.setIdentifier(e.target.value)}
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          placeholder="例: ghp_****abcd"
        />
      </div>

      <ServiceTypeSelect
        services={f.services}
        serviceId={f.serviceId}
        typeId={f.typeId}
        onChange={f.setServiceType}
        canCreate={can('settings', 'create')}
        createServicePath="/api/settings/services"
        createTypePath={(svc) => `/api/settings/services/${svc}/location-types`}
        onOptionsReload={f.reloadOptions}
        typeLabel="タイプ"
      />

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">Note</label>
        <textarea
          maxLength={1000}
          value={f.note}
          onChange={(e) => f.setNote(e.target.value)}
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 resize-none"
          rows={3}
          placeholder="メモ（任意）"
        />
      </div>

      <AdminSelectField
        users={f.admins.users}
        currentUserId={f.admins.currentUserId}
        selectedUserIds={f.admins.adminUserIds ?? []}
        onChange={f.admins.setAdminUserIds}
        error={f.admins.usersError}
      />
    </>
  )
}
