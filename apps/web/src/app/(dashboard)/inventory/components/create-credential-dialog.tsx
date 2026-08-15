'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { Loader2, X } from 'lucide-react'
import { SENSITIVITY_OPTIONS } from '@/lib/constants'
import { usePermission } from '@/components/auth/permission-provider'
import { ServiceTypeSelect } from '@/components/service-type-select'
import { useCredentialServiceOptions } from '@/hooks/use-service-options'
import { useAdminSelection } from '@/hooks/use-organization-users'
import type { SubmitResult } from '@/lib/api-error'
import { TeamCombobox } from './team-combobox'
import { AdminSelectField } from './admin-select-field'

export type CreateCredentialFormData = {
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

/** 管理者は useAdminSelection が保持するため、フォーム state からは除く */
type CreateCredentialFormFields = Omit<CreateCredentialFormData, 'adminUserIds'>

type TeamOption = {
  id: string
  name: string
}

export type CreateCredentialDialogProps = {
  open: boolean
  onClose: () => void
  /** 失敗時は入力を保持し、返されたメッセージをダイアログ内に表示する */
  onSubmit: (data: CreateCredentialFormData) => Promise<SubmitResult>
  isSubmitting: boolean
}

export function CreateCredentialDialog({ open, onClose, onSubmit, isSubmitting }: CreateCredentialDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const { can } = usePermission()
  const [form, setForm] = useState<CreateCredentialFormFields>({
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
  const [submitError, setSubmitError] = useState<string | null>(null)
  const { services, reload: reloadServices } = useCredentialServiceOptions(open)
  const { users, currentUserId, adminUserIds, setAdminUserIds, usersError } = useAdminSelection(open)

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
  }, [open])

  function handleChange(field: keyof CreateCredentialFormFields, value: string) {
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
    setSubmitError(null)
    const result = await onSubmit({ ...form, adminUserIds })
    if (!result.ok) {
      // 失敗時は入力を保持したまま、サーバーが返した理由をそのまま表示する
      setSubmitError(result.error)
    }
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
        {submitError && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {submitError}
          </div>
        )}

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
          error={usersError}
        />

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
