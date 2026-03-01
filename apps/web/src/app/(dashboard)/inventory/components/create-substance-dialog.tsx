'use client'

import { useState, useEffect } from 'react'
import { Loader2, X } from 'lucide-react'

type CreateSubstanceFormData = {
  serviceName: string
  keyType: string
  purpose: string
  permissions: string
  ownerTeamId: string
  ownerTeamName: string
  sensitivityLevel: string
  rotationPeriodDays: string
  identifierHint: string
}

type TeamOption = {
  id: string
  name: string
}

export type CreateSubstanceDialogProps = {
  open: boolean
  onClose: () => void
  onSubmit: (data: CreateSubstanceFormData) => Promise<void>
  isSubmitting: boolean
}

const KEY_TYPE_OPTIONS = [
  { value: 'pat', label: 'PAT' },
  { value: 'access_key', label: 'アクセスキー' },
  { value: 'service_account', label: 'サービスアカウント' },
  { value: 'api_key', label: 'APIキー' },
  { value: 'deploy_key', label: 'デプロイキー' },
  { value: 'oauth_token', label: 'OAuthトークン' },
  { value: 'ssh_key', label: 'SSHキー' },
]

const SENSITIVITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
]

export function CreateSubstanceDialog({ open, onClose, onSubmit, isSubmitting }: CreateSubstanceDialogProps) {
  const [form, setForm] = useState<CreateSubstanceFormData>({
    serviceName: '',
    keyType: 'pat',
    purpose: '',
    permissions: '',
    ownerTeamId: '',
    ownerTeamName: '',
    sensitivityLevel: 'medium',
    rotationPeriodDays: '',
    identifierHint: '',
  })
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [teamsFetchError, setTeamsFetchError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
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
      } catch (err) {
        setTeams([])
        setTeamsFetchError(`チーム一覧の取得に失敗しました: ${err instanceof Error ? err.message : '不明なエラー'}`)
      }
    }
    fetchTeams()
  }, [open])

  if (!open) return null

  function handleChange(field: keyof CreateSubstanceFormData, value: string) {
    setForm((f) => ({ ...f, [field]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await onSubmit(form)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl mx-4">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h3 className="text-sm font-semibold text-gray-900">Substance を追加</h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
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
              <select
                value={form.ownerTeamId}
                onChange={(e) => {
                  const selectedTeam = teams.find((t) => t.id === e.target.value)
                  setForm((f) => ({
                    ...f,
                    ownerTeamId: e.target.value,
                    ownerTeamName: selectedTeam?.name ?? '',
                  }))
                }}
                className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
              >
                <option value="">選択してください</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
              {teamsFetchError && (
                <p className="text-xs text-red-500 mt-1">{teamsFetchError}</p>
              )}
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
              disabled={isSubmitting || !form.serviceName}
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
      </div>
    </div>
  )
}
