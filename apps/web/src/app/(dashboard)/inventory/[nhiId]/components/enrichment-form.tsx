'use client'

import { useState, useEffect, useCallback } from 'react'
import { Loader2 } from 'lucide-react'
import { SENSITIVITY_OPTIONS } from '@/lib/constants'
import { usePermission } from '@/components/auth/permission-provider'
import { ServiceTypeSelect, type ServiceTypeOption } from '@/components/service-type-select'
import { TeamCombobox } from '../../components/team-combobox'
import { UserCombobox } from '../../components/user-combobox'

export type EnrichmentFormData = {
  serviceId: string
  keyTypeId: string
  purpose: string
  permissions: string
  ownerTeamId: string
  sensitivityLevel: string
  rotationPeriodDays: string
  identifierHint: string
  adminUserIds: string[]
}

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
  const [form, setForm] = useState<EnrichmentFormData>({
    serviceId: '',
    keyTypeId: '',
    purpose: '',
    permissions: '',
    ownerTeamId: '',
    sensitivityLevel: 'medium',
    rotationPeriodDays: '',
    identifierHint: '',
    adminUserIds: [],
  })
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [teamsFetchError, setTeamsFetchError] = useState<string | null>(null)
  const [services, setServices] = useState<ServiceTypeOption[]>([])

  const fetchServices = useCallback(async () => {
    const servicesRes = await fetch('/api/settings/services')
    if (servicesRes.ok) {
      const data = await servicesRes.json()
      // ServiceTypeSelect 用に keyTypes → types へ正規化
      setServices(
        (data.services as { id: string; name: string; keyTypes: { id: string; name: string }[] }[]).map(
          (s) => ({ id: s.id, name: s.name, types: s.keyTypes }),
        ),
      )
    }
  }, [])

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
        await fetchServices()
      } catch (err) {
        setTeams([])
        setTeamsFetchError(`データの取得に失敗しました: ${err instanceof Error ? err.message : '不明なエラー'}`)
      }
    }
    fetchData()
  }, [fetchServices])

  function handleChange(field: keyof EnrichmentFormData, value: string) {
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
    await onSubmit(form)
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
          onOptionsReload={fetchServices}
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

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">管理者（任意）</label>
        <UserCombobox
          multiple
          users={users}
          currentUserId={currentUserId}
          selectedUserIds={form.adminUserIds}
          onChange={(ids) => setForm((f) => ({ ...f, adminUserIds: ids }))}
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
