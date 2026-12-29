'use client'

import { useState, useEffect, useId } from 'react'
import { CREDENTIAL_NAME_MAX_LENGTH } from '@seiton/shared'
import { FormFooter } from '@/components/form-footer'
import { Field, Input, Select } from '@/components/ui/field'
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
  const formId = useId()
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
    <form onSubmit={handleSubmit} className="space-y-4 rounded-lg border bg-background p-5">
      <h3 className="text-sm font-semibold">Credential を編集</h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field htmlFor={`${formId}-name`} label="名前" className="sm:col-span-2">
          <Input
            id={`${formId}-name`}
            type="text"
            value={form.name}
            maxLength={CREDENTIAL_NAME_MAX_LENGTH}
            onChange={(e) => handleChange('name', e.target.value)}
            placeholder="例: 本番デプロイ用 GitHub PAT"
          />
        </Field>
        <Field htmlFor={`${formId}-service`} label="サービス" required>
          <Select
            id={`${formId}-service`}
            required
            value={form.serviceId}
            onChange={(e) => handleChange('serviceId', e.target.value)}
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
          </Select>
        </Field>
        <Field htmlFor={`${formId}-key-type`} label="キータイプ" required>
          <Select
            id={`${formId}-key-type`}
            required
            value={form.keyTypeId}
            onChange={(e) => handleChange('keyTypeId', e.target.value)}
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
          </Select>
        </Field>
        <Field htmlFor={`${formId}-purpose`} label="用途">
          <Input
            id={`${formId}-purpose`}
            type="text"
            value={form.purpose}
            onChange={(e) => handleChange('purpose', e.target.value)}
            placeholder="例: CI/CD デプロイ用"
          />
        </Field>
        <Field htmlFor={`${formId}-owner-team`} label="オーナーチーム">
          <TeamCombobox
            id={`${formId}-owner-team`}
            teams={teams}
            selectedTeamId={selectedTeamId}
            onSelect={(teamId) => {
              setSelectedTeamId(teamId)
              setForm((f) => ({ ...f, ownerTeamId: teamId }))
            }}
            error={teamsFetchError}
          />
        </Field>
        <Field htmlFor={`${formId}-sensitivity`} label="機密レベル">
          <Select
            id={`${formId}-sensitivity`}
            value={form.sensitivityLevel}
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
            value={form.rotationPeriodDays}
            onChange={(e) => handleChange('rotationPeriodDays', e.target.value)}
            placeholder="例: 90"
          />
        </Field>
        <Field htmlFor={`${formId}-last-rotated`} label="最終ローテーション日">
          <Input
            id={`${formId}-last-rotated`}
            type="date"
            value={form.lastRotatedAt}
            onChange={(e) => handleChange('lastRotatedAt', e.target.value)}
          />
        </Field>
      </div>

      <FormFooter
        onCancel={onCancel}
        submitLabel="保存する"
        busyLabel="保存中..."
        isSubmitting={isSubmitting}
        disabled={!form.serviceId || !form.keyTypeId}
        className="pt-2"
      />
    </form>
  )
}
