'use client'

import { useState, useEffect } from 'react'
import { Loader2 } from 'lucide-react'
import { SENSITIVITY_OPTIONS } from '@/lib/constants'
import { usePermission } from '@/components/auth/permission-provider'
import { ServiceTypeSelect } from '@/components/service-type-select'
import { useCredentialServiceOptions } from '@/hooks/use-service-options'
import { useAdminDefault } from '@/hooks/use-organization-users'
import { TeamCombobox } from '../../components/team-combobox'
import { AdminSelectField } from '../../components/admin-select-field'

export type EnrichmentFormData = {
  serviceId: string
  keyTypeId: string
  purpose: string
  permissions: string
  ownerTeamId: string
  sensitivityLevel: string
  rotationPeriodDays: string
  identifierHint: string
  /** 未確定（ユーザー一覧の取得前・取得失敗）の場合は undefined。送信時は省略され作成者が管理者になる */
  adminUserIds: string[] | undefined
}

/** 管理者は useAdminDefault が保持するため、フォーム state からは除く */
type EnrichmentFormFields = Omit<EnrichmentFormData, 'adminUserIds'>

type TeamOption = {
  id: string
  name: string
}

type UserOption = {
  id: string
  name: string
  email: string
}

export type EnrichmentFormProps = {
  onSubmit: (data: EnrichmentFormData) => Promise<void>
  onCancel: () => void
  isSubmitting: boolean
  users: UserOption[]
  currentUserId: string | null
  embedded?: boolean
}

export function EnrichmentForm({ onSubmit, onCancel, isSubmitting, users, currentUserId, embedded }: EnrichmentFormProps) {
  const { can } = usePermission()
  const [form, setForm] = useState<EnrichmentFormFields>({
    serviceId: '',
    keyTypeId: '',
    purpose: '',
    permissions: '',
    ownerTeamId: '',
    sensitivityLevel: 'medium',
    rotationPeriodDays: '',
    identifierHint: '',
  })
  const { adminUserIds, setAdminUserIds } = useAdminDefault(true, currentUserId)
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [teamsFetchError, setTeamsFetchError] = useState<string | null>(null)
  const { services, reload: reloadServices } = useCredentialServiceOptions(true)

  useEffect(() => {
    async function fetchData() {
      try {
        const teamsRes = await fetch('/api/teams')
        if (teamsRes.ok) {
          const data = await teamsRes.json()
          setTeams(data.items)
          setTeamsFetchError(null)
        } else {
          setTeams([])
          setTeamsFetchError('チーム一覧の取得に失敗しました')
        }
      } catch (err) {
        setTeams([])
        setTeamsFetchError(`データの取得に失敗しました: ${err instanceof Error ? err.message : '不明なエラー'}`)
      }
    }
    fetchData()
  }, [])

  function handleChange(field: keyof EnrichmentFormFields, value: string) {
    setForm((f) => {
      const next = { ...f, [field]: value }
      if (field === 'serviceId') {
        next.keyTypeId = ''
      }
      return next
    })
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await onSubmit({ ...form, adminUserIds })
  }

  return (
    <form onSubmit={handleSubmit} className={embedded ? 'space-y-4' : 'border rounded-lg p-5 bg-white space-y-4'}>
      {!embedded && <h3 className="text-sm font-semibold text-gray-900">Credential 登録</h3>}

      <div className="grid grid-cols-2 gap-4">
        <ServiceTypeSelect
          services={services}
          serviceId={form.serviceId}
          typeId={form.keyTypeId}
          onChange={(serviceId, keyTypeId) =>
            setForm((f) => ({ ...f, serviceId, keyTypeId }))
          }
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
            value={form.purpose}
            onChange={(e) => handleChange('purpose', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: CI/CD デプロイ用"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">権限</label>
          <input
            type="text"
            value={form.permissions}
            onChange={(e) => handleChange('permissions', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: repo, admin:org"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">オーナーチーム</label>
          <TeamCombobox
            teams={teams}
            selectedTeamId={form.ownerTeamId}
            onSelect={(teamId) => {
              setForm((f) => ({ ...f, ownerTeamId: teamId }))
            }}
            error={teamsFetchError}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">機密レベル</label>
          <select
            value={form.sensitivityLevel}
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
            value={form.rotationPeriodDays}
            onChange={(e) => handleChange('rotationPeriodDays', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: 90"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">識別ヒント</label>
          <input
            type="text"
            value={form.identifierHint}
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
        onChange={setAdminUserIds}
      />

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
          disabled={isSubmitting || !form.serviceId || !form.keyTypeId}
          className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
        >
          {isSubmitting ? (
            <span className="flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              登録中...
            </span>
          ) : (
            '登録する'
          )}
        </button>
      </div>
    </form>
  )
}
