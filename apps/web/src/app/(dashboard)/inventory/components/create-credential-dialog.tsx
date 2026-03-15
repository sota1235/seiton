'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { Loader2, X } from 'lucide-react'
import { SENSITIVITY_OPTIONS } from '@/lib/constants'
import { TeamCombobox } from './team-combobox'

type ServiceOption = {
  id: string
  name: string
  keyTypes: { id: string; name: string }[]
}

type CreateCredentialFormData = {
  serviceId: string
  keyTypeId: string
  purpose: string
  permissions: string
  ownerTeamId: string
  sensitivityLevel: string
  rotationPeriodDays: string
  identifierHint: string
}

type TeamOption = {
  id: string
  name: string
}

export type CreateCredentialDialogProps = {
  open: boolean
  onClose: () => void
  onSubmit: (data: CreateCredentialFormData) => Promise<void>
  isSubmitting: boolean
}

export function CreateCredentialDialog({ open, onClose, onSubmit, isSubmitting }: CreateCredentialDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [form, setForm] = useState<CreateCredentialFormData>({
    serviceId: '',
    keyTypeId: '',
    purpose: '',
    permissions: '',
    ownerTeamId: '',
    sensitivityLevel: 'medium',
    rotationPeriodDays: '',
    identifierHint: '',
  })
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [teamsFetchError, setTeamsFetchError] = useState<string | null>(null)
  const [services, setServices] = useState<ServiceOption[]>([])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      if (!dialog.open) dialog.showModal()
    } else {
      if (dialog.open) dialog.close()
    }
  }, [open])

  const handleCancel = useCallback((e: Event) => {
    e.preventDefault()
    onClose()
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  useEffect(() => {
    if (!open) return
    async function fetchData() {
      try {
        const [teamsRes, servicesRes] = await Promise.all([
          fetch('/api/teams'),
          fetch('/api/credential-options'),
        ])
        if (teamsRes.ok) {
          const data = await teamsRes.json()
          setTeams(data.items)
          setTeamsFetchError(null)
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
  }, [open])

  const selectedService = services.find((s) => s.id === form.serviceId)
  const keyTypeOptions = selectedService?.keyTypes ?? []

  function handleChange(field: keyof CreateCredentialFormData, value: string) {
    setForm((f) => {
      const next = { ...f, [field]: value }
      // サービス変更時はキータイプをリセット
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
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-2xl">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">Credential を追加</h3>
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
              サービス <span className="text-red-500">*</span>
            </label>
            <select
              required
              value={form.serviceId}
              onChange={(e) => handleChange('serviceId', e.target.value)}
              className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            >
              <option value="">選択してください</option>
              {services.map((svc) => (
                <option key={svc.id} value={svc.id}>
                  {svc.name}
                </option>
              ))}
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
              {keyTypeOptions.map((kt) => (
                <option key={kt.id} value={kt.id}>
                  {kt.name}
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
            disabled={isSubmitting || !form.serviceId || !form.keyTypeId}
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
    </dialog>
  )
}
