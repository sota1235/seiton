'use client'

import { useId } from 'react'
import { CREDENTIAL_NAME_MAX_LENGTH } from '@seiton/shared'
import { SENSITIVITY_OPTIONS } from '@/lib/constants'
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
  const nameInputId = useId()
  const { can } = usePermission()
  const { services, reload: reloadServices } = useCredentialServiceOptions(enabled)
  const { teams, error: teamsError } = useTeamOptions(enabled)

  function handleChange(field: keyof CredentialFieldValues, value: string) {
    onChange({ ...values, [field]: value })
  }

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <label htmlFor={nameInputId} className="block text-xs font-medium text-gray-600 mb-1">名前</label>
          <input
            id={nameInputId}
            type="text"
            value={values.name}
            maxLength={CREDENTIAL_NAME_MAX_LENGTH}
            onChange={(e) => handleChange('name', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: 本番デプロイ用 GitHub PAT"
          />
        </div>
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
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">用途</label>
          <input
            type="text"
            value={values.purpose}
            onChange={(e) => handleChange('purpose', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: CI/CD デプロイ用"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">権限</label>
          <input
            type="text"
            value={values.permissions}
            onChange={(e) => handleChange('permissions', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: repo, admin:org"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">オーナーチーム</label>
          <TeamCombobox
            teams={teams}
            selectedTeamId={values.ownerTeamId}
            onSelect={(teamId) => handleChange('ownerTeamId', teamId)}
            error={teamsError}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">機密レベル</label>
          <select
            value={values.sensitivityLevel}
            onChange={(e) => handleChange('sensitivityLevel', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          >
            {SENSITIVITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            ローテーション間隔（日）
          </label>
          <input
            type="number"
            min="1"
            value={values.rotationPeriodDays}
            onChange={(e) => handleChange('rotationPeriodDays', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: 90"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">識別ヒント</label>
          <input
            type="text"
            value={values.identifierHint}
            onChange={(e) => handleChange('identifierHint', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: abcd（末尾4文字）"
          />
        </div>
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
