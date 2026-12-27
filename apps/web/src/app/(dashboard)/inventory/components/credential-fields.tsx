'use client'

import { useId } from 'react'
import { CREDENTIAL_NAME_MAX_LENGTH } from '@seiton/shared'
import { SENSITIVITY_OPTIONS } from '@/lib/constants'
import { Field, Input, Select } from '@/components/ui/field'
import { usePermission } from '@/components/auth/permission-provider'
import { ServiceTypeSelect } from '@/components/service-type-select'
import { useCredentialServiceOptions } from '@/hooks/use-service-options'
import { useTeamOptions } from '@/hooks/use-team-options'
import type { OrganizationUserOption } from '@/hooks/use-organization-users'
import { TeamCombobox } from './team-combobox'
import { AdminSelectField } from './admin-select-field'

/** Credential 作成フォームの入力値（すべて文字列。数値・JSON への変換は送信側で行う） */
export type CredentialFieldValues = {
  serviceId: string
  keyTypeId: string
  name: string
  purpose: string
  permissions: string
  ownerTeamId: string
  sensitivityLevel: string
  rotationPeriodDays: string
  identifierHint: string
}

export const EMPTY_CREDENTIAL_FIELDS: CredentialFieldValues = {
  serviceId: '',
  keyTypeId: '',
  name: '',
  purpose: '',
  permissions: '',
  ownerTeamId: '',
  sensitivityLevel: 'medium',
  rotationPeriodDays: '',
  identifierHint: '',
}

/** サービスとキータイプが選ばれていれば送信できる */
export function isCredentialFieldsComplete(values: CredentialFieldValues): boolean {
  return Boolean(values.serviceId && values.keyTypeId)
}

export type CredentialFieldsProps = {
  values: CredentialFieldValues
  onChange: (values: CredentialFieldValues) => void
  /** サービス・チームの選択肢を取得するか。ダイアログの open に連動させる */
  enabled?: boolean
  /** 管理者。未確定（ユーザー一覧の取得前・取得失敗）の場合は undefined */
  adminUserIds: string[] | undefined
  onAdminUserIdsChange: (userIds: string[]) => void
  users: OrganizationUserOption[]
  currentUserId: string | null
  usersError?: string | null
}

/**
 * Credential 作成時の入力欄一式。
 * Inventory からの直接作成と Location 詳細からの Enrichment で
 * 項目・既定値がずれないよう、両方がこのコンポーネントを使う
 */
export function CredentialFields({
  values,
  onChange,
  enabled = true,
  adminUserIds,
  onAdminUserIdsChange,
  users,
  currentUserId,
  usersError,
}: CredentialFieldsProps) {
  const formId = useId()
  const { can } = usePermission()
  const { services, reload: reloadServices } = useCredentialServiceOptions(enabled)
  const { teams, error: teamsError } = useTeamOptions(enabled)

  function handleChange(field: keyof CredentialFieldValues, value: string) {
    onChange({ ...values, [field]: value })
  }

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field htmlFor={`${formId}-name`} label="名前" className="sm:col-span-2">
          <Input
            id={`${formId}-name`}
            type="text"
            value={values.name}
            maxLength={CREDENTIAL_NAME_MAX_LENGTH}
            onChange={(e) => handleChange('name', e.target.value)}
            placeholder="例: 本番デプロイ用 GitHub PAT"
          />
        </Field>
        <ServiceTypeSelect
          services={services}
          serviceId={values.serviceId}
          typeId={values.keyTypeId}
          // サービスを変えるとキータイプは選び直しになる
          onChange={(serviceId, keyTypeId) => onChange({ ...values, serviceId, keyTypeId })}
          canCreate={can('settings', 'create')}
          createServicePath="/api/settings/services"
          createTypePath={(svc) => `/api/settings/services/${svc}/key-types`}
          onOptionsReload={reloadServices}
          typeLabel="キータイプ"
        />
        <Field htmlFor={`${formId}-purpose`} label="用途">
          <Input
            id={`${formId}-purpose`}
            type="text"
            value={values.purpose}
            onChange={(e) => handleChange('purpose', e.target.value)}
            placeholder="例: CI/CD デプロイ用"
          />
        </Field>
        <Field htmlFor={`${formId}-permissions`} label="権限">
          <Input
            id={`${formId}-permissions`}
            type="text"
            value={values.permissions}
            onChange={(e) => handleChange('permissions', e.target.value)}
            placeholder="例: repo, admin:org"
          />
        </Field>
        <Field htmlFor={`${formId}-owner-team`} label="オーナーチーム">
          <TeamCombobox
            id={`${formId}-owner-team`}
            teams={teams}
            selectedTeamId={values.ownerTeamId}
            onSelect={(teamId) => handleChange('ownerTeamId', teamId)}
            error={teamsError}
          />
        </Field>
        <Field htmlFor={`${formId}-sensitivity`} label="機密レベル">
          <Select
            id={`${formId}-sensitivity`}
            value={values.sensitivityLevel}
            onChange={(e) => handleChange('sensitivityLevel', e.target.value)}
          >
            {SENSITIVITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field htmlFor={`${formId}-rotation-period`} label="ローテーション間隔（日）">
          <Input
            id={`${formId}-rotation-period`}
            type="number"
            min="1"
            value={values.rotationPeriodDays}
            onChange={(e) => handleChange('rotationPeriodDays', e.target.value)}
            placeholder="例: 90"
          />
        </Field>
        <Field htmlFor={`${formId}-identifier-hint`} label="識別ヒント">
          <Input
            id={`${formId}-identifier-hint`}
            type="text"
            value={values.identifierHint}
            onChange={(e) => handleChange('identifierHint', e.target.value)}
            placeholder="例: abcd（末尾4文字）"
          />
        </Field>
      </div>

      <AdminSelectField
        users={users}
        currentUserId={currentUserId}
        selectedUserIds={adminUserIds ?? []}
        onChange={onAdminUserIdsChange}
        error={usersError}
      />
    </>
  )
}
