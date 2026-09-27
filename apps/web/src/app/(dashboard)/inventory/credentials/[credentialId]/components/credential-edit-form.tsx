'use client'

import { useState, useEffect, useId } from 'react'
import { Loader2 } from 'lucide-react'
import { CREDENTIAL_NAME_MAX_LENGTH } from '@seiton/shared'
import { SENSITIVITY_OPTIONS } from '@/lib/constants'
import { TeamCombobox } from '../../../components/team-combobox'

type ServiceOption = {
  id: string
  name: string
  keyTypes: { id: string; name: string }[]
}

export type CredentialEditFormData = {
  name: string
  serviceId: string
  keyTypeId: string
  purpose: string
  ownerTeamId: string
  sensitivityLevel: string
  rotationPeriodDays: string
  lastRotatedAt: string
}

export type CredentialEditFormProps = {
  initialData: CredentialEditFormData
  initialServiceName?: string
  initialKeyTypeName?: string
  onSubmit: (data: CredentialEditFormData) => Promise<void>
  onCancel: () => void
  isSubmitting: boolean
}

type TeamOption = {
  id: string
  name: string
}

export function CredentialEditForm({ initialData, initialServiceName, initialKeyTypeName, onSubmit, onCancel, isSubmitting }: CredentialEditFormProps) {
  const nameInputId = useId()
  const [form, setForm] = useState<CredentialEditFormData>(initialData)
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [teamsFetchError, setTeamsFetchError] = useState<string | null>(null)
  const [selectedTeamId, setSelectedTeamId] = useState('')
  const [services, setServices] = useState<ServiceOption[]>([])

  useEffect(() => {
    async function fetchData() {
      try {
        const [teamsRes, servicesRes] = await Promise.all([
          fetch('/api/teams'),
          fetch('/api/settings/services'),
        ])
        if (teamsRes.ok) {
          const data = await teamsRes.json()
          setTeams(data.items)
          setTeamsFetchError(null)
          if (initialData.ownerTeamId) setSelectedTeamId(initialData.ownerTeamId)
        } else {
          setTeams([])
          setTeamsFetchError('チーム一覧の取得に失敗しました')
        }
        if (servicesRes.ok) {
          const data = await servicesRes.json()
          setServices(data.services)
        }
      } catch (err) {
        setTeams([])
        setTeamsFetchError(`データの取得に失敗しました: ${err instanceof Error ? err.message : '不明なエラー'}`)
      }
    }
    fetchData()
  }, [initialData.ownerTeamId])

  const servicesLoaded = services.length > 0
  const selectedService = services.find((s) => s.id === form.serviceId)
  const keyTypeOptions = selectedService?.keyTypes ?? []

  function handleChange(field: keyof CredentialEditFormData, value: string) {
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
    <form onSubmit={handleSubmit} className="border rounded-lg p-5 bg-white space-y-4">
      <h3 className="text-sm font-semibold text-gray-900">Credential 編集</h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <label htmlFor={nameInputId} className="block text-xs font-medium text-gray-600 mb-1">名前</label>
          <input
            id={nameInputId}
            type="text"
            value={form.name}
            maxLength={CREDENTIAL_NAME_MAX_LENGTH}
            onChange={(e) => handleChange('name', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: 本番デプロイ用 GitHub PAT"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            サービス <span className="text-red-500">*</span>
          </label>
          <select
            required
            value={form.serviceId}
            onChange={(e) => handleChange('serviceId', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          >
            <option value="">選択してください</option>
            {servicesLoaded ? (
              services.map((svc) => (
                <option key={svc.id} value={svc.id}>
                  {svc.name}
                </option>
              ))
            ) : (
              initialData.serviceId && (
                <option value={initialData.serviceId}>
                  {initialServiceName ?? initialData.serviceId}
                </option>
              )
            )}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            キータイプ <span className="text-red-500">*</span>
          </label>
          <select
            required
            value={form.keyTypeId}
            onChange={(e) => handleChange('keyTypeId', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            disabled={!form.serviceId}
          >
            <option value="">選択してください</option>
            {servicesLoaded ? (
              keyTypeOptions.map((kt) => (
                <option key={kt.id} value={kt.id}>
                  {kt.name}
                </option>
              ))
            ) : (
              initialData.keyTypeId && (
                <option value={initialData.keyTypeId}>
                  {initialKeyTypeName ?? initialData.keyTypeId}
                </option>
              )
            )}
          </select>
        </div>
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
          <label className="block text-xs font-medium text-gray-600 mb-1">オーナーチーム</label>
          <TeamCombobox
            teams={teams}
            selectedTeamId={selectedTeamId}
            onSelect={(teamId) => {
              setSelectedTeamId(teamId)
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
          <label className="block text-xs font-medium text-gray-600 mb-1">最終ローテーション日</label>
          <input
            type="date"
            value={form.lastRotatedAt}
            onChange={(e) => handleChange('lastRotatedAt', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          />
        </div>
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
