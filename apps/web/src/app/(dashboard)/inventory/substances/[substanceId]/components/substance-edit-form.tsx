'use client'

import { useState, useEffect } from 'react'
import { Loader2 } from 'lucide-react'
import { KEY_TYPE_OPTIONS, SENSITIVITY_OPTIONS } from '@/lib/constants'
import { TeamCombobox } from '../../../components/team-combobox'

export type SubstanceEditFormData = {
  serviceName: string
  keyType: string
  purpose: string
  permissions: string
  ownerTeamName: string
  sensitivityLevel: string
  rotationPeriodDays: string
  lastRotatedAt: string
}

export type SubstanceEditFormProps = {
  initialData: SubstanceEditFormData
  onSubmit: (data: SubstanceEditFormData) => Promise<void>
  onCancel: () => void
  isSubmitting: boolean
}

type TeamOption = {
  id: string
  name: string
}

export function SubstanceEditForm({ initialData, onSubmit, onCancel, isSubmitting }: SubstanceEditFormProps) {
  const [form, setForm] = useState<SubstanceEditFormData>(initialData)
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [teamsFetchError, setTeamsFetchError] = useState<string | null>(null)
  const [selectedTeamId, setSelectedTeamId] = useState('')

  useEffect(() => {
    async function fetchTeams() {
      try {
        const res = await fetch('/api/teams')
        if (!res.ok) {
          setTeams([])
          setTeamsFetchError('チーム一覧の取得に失敗しました')
          return
        }
        const data = await res.json()
        setTeams(data.items)
        setTeamsFetchError(null)
        const matched = (data.items as TeamOption[]).find((t) => t.name === initialData.ownerTeamName)
        if (matched) setSelectedTeamId(matched.id)
      } catch (err) {
        setTeams([])
        setTeamsFetchError(`チーム一覧の取得に失敗しました: ${err instanceof Error ? err.message : '不明なエラー'}`)
      }
    }
    fetchTeams()
  }, [initialData.ownerTeamName])

  function handleChange(field: keyof SubstanceEditFormData, value: string) {
    setForm((f) => ({ ...f, [field]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await onSubmit(form)
  }

  return (
    <form onSubmit={handleSubmit} className="border rounded-lg p-5 bg-white space-y-4">
      <h3 className="text-sm font-semibold text-gray-900">Substance 編集</h3>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            サービス名 <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            value={form.serviceName}
            onChange={(e) => handleChange('serviceName', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: Deploy Bot"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            キータイプ <span className="text-red-500">*</span>
          </label>
          <select
            value={form.keyType}
            onChange={(e) => handleChange('keyType', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          >
            {KEY_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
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
            selectedTeamId={selectedTeamId}
            onSelect={(teamId, teamName) => {
              setSelectedTeamId(teamId)
              setForm((f) => ({ ...f, ownerTeamName: teamName }))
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
          disabled={isSubmitting || !form.serviceName}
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
