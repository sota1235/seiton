'use client'

import { useId, useState } from 'react'
import { LOCATION_NAME_MAX_LENGTH } from '@seiton/shared'
import { usePermission } from '@/components/auth/permission-provider'
import { Field, Input, Textarea } from '@/components/ui/field'
import { ServiceTypeSelect } from '@/components/service-type-select'
import { useLocationOptions } from '@/hooks/use-service-options'
import { useAdminSelection } from '@/hooks/use-organization-users'
import { AdminSelectField } from './admin-select-field'

export type ManualLocationFormData = {
  name: string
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
  const [name, setName] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [typeId, setTypeId] = useState('')
  const [note, setNote] = useState('')
  const { services, reload: reloadOptions } = useLocationOptions(open)
  const admins = useAdminSelection(open)

  const values: ManualLocationFormData = {
    name,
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
      setName('')
      setIdentifier('')
      setServiceId('')
      setTypeId('')
      setNote('')
    },
    fields: {
      name,
      setName,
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

/** Location 手動登録の入力欄（名前・識別子・サービス / タイプ・Note・管理者） */
export function ManualLocationFields({ form }: { form: ManualLocationForm }) {
  const formId = useId()
  const { can } = usePermission()
  const f = form.fields

  return (
    <>
      <Field htmlFor={`${formId}-name`} label="名前">
        <Input
          id={`${formId}-name`}
          type="text"
          maxLength={LOCATION_NAME_MAX_LENGTH}
          value={f.name}
          onChange={(e) => f.setName(e.target.value)}
          placeholder="例: 本番デプロイ用の AWS キー"
        />
      </Field>

      <Field htmlFor={`${formId}-identifier`} label="識別子" required>
        <Input
          id={`${formId}-identifier`}
          type="text"
          required
          maxLength={500}
          value={f.identifier}
          onChange={(e) => f.setIdentifier(e.target.value)}
          placeholder="例: ghp_****abcd"
        />
      </Field>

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

      <Field htmlFor={`${formId}-note`} label="Note">
        <Textarea
          id={`${formId}-note`}
          maxLength={1000}
          value={f.note}
          onChange={(e) => f.setNote(e.target.value)}
          rows={3}
          placeholder="メモ（任意）"
        />
      </Field>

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
