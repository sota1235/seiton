'use client'

import { useState } from 'react'
import { toManualPermissions } from '@seiton/shared'
import { Dialog } from '@/components/dialog'
import { useCredentialServiceOptions } from '@/hooks/use-service-options'
import {
  EMPTY_LINK_CANDIDATE_FILTERS,
  LinkCandidatePicker,
  type LinkCandidateFilters,
} from '../../components/link-candidate-picker'
import { EnrichmentForm } from './enrichment-form'
import type { EnrichmentFormData } from './enrichment-form'

type Tab = 'existing' | 'new'

type CredentialSearchResult = {
  id: string
  service: { id: string; name: string }
  keyType: { id: string; name: string }
  name?: string | null
  ownerTeamName: string | null
  ownerTeamId: string | null
  locationCount: number
}

type UserOption = {
  id: string
  name: string
  email: string
}

export type AddCredentialDialogProps = {
  open: boolean
  onClose: () => void
  locationId: string
  nhiId: string
  onLinked: () => void
  users: UserOption[]
  currentUserId: string | null
}

export function AddCredentialDialog({
  open,
  onClose,
  locationId,
  nhiId,
  onLinked,
  users,
  currentUserId,
}: AddCredentialDialogProps) {
  const [tab, setTab] = useState<Tab>('existing')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Existing tab state（タブを切り替えても絞り込みを保持するためダイアログ側で持つ）
  const [filters, setFilters] = useState<LinkCandidateFilters>(EMPTY_LINK_CANDIDATE_FILTERS)
  const { services } = useCredentialServiceOptions(open)

  // New tab state
  const [enrichSubmitting, setEnrichSubmitting] = useState(false)

  function resetState() {
    setTab('existing')
    setFilters(EMPTY_LINK_CANDIDATE_FILTERS)
    setIsSubmitting(false)
    setEnrichSubmitting(false)
  }

  function handleClose() {
    resetState()
    onClose()
  }

  async function handleLinkExisting(credentialId: string) {
    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/inventory/credentials/${credentialId}/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId }),
      })
      if (res.ok) {
        onLinked()
        handleClose()
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleEnrichSubmit(formData: EnrichmentFormData) {
    setEnrichSubmitting(true)
    try {
      const body: Record<string, unknown> = {
        serviceId: formData.serviceId,
        keyTypeId: formData.keyTypeId,
      }
      if (formData.name.trim()) body.name = formData.name.trim()
      if (formData.purpose) body.purpose = formData.purpose
      // 権限欄は自由入力だが、API は permissions jsonb オブジェクトを受け取る
      const permissions = toManualPermissions(formData.permissions)
      if (permissions) body.permissions = permissions
      if (formData.ownerTeamId) body.ownerTeamId = formData.ownerTeamId
      if (formData.sensitivityLevel) body.sensitivityLevel = formData.sensitivityLevel
      if (formData.rotationPeriodDays) body.rotationPeriodDays = Number(formData.rotationPeriodDays)
      if (formData.identifierHint) body.identifierHint = formData.identifierHint
      // 未確定（ユーザー一覧の取得前・取得失敗）のときは送らず、作成者を管理者にする。
      // 空配列は「管理者なしで作成する」の明示指定なのでそのまま送る
      if (formData.adminUserIds) body.adminUserIds = formData.adminUserIds

      const res = await fetch(`/api/inventory/${nhiId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enrichment: body }),
      })
      if (res.ok) {
        onLinked()
        handleClose()
      }
    } finally {
      setEnrichSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} title="Credential を登録" className="max-w-lg">

      {/* Tab switcher */}
      <div className="flex border-b">
        <button
          onClick={() => { if (tab !== 'existing') setTab('existing') }}
          className={`flex-1 text-sm py-2.5 text-center transition-colors ${
            tab === 'existing'
              ? 'text-gray-900 border-b-2 border-gray-900 font-medium'
              : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          既存の Credential を紐づける
        </button>
        <button
          onClick={() => setTab('new')}
          className={`flex-1 text-sm py-2.5 text-center transition-colors ${
            tab === 'new'
              ? 'text-gray-900 border-b-2 border-gray-900 font-medium'
              : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          新規の Credential を作成する
        </button>
      </div>

      {tab === 'existing' ? (
        open && (
          <LinkCandidatePicker<CredentialSearchResult>
            endpoint="/api/inventory/credentials?status=active"
            typeParam="keyTypeId"
            typeLabel="キータイプ"
            services={services}
            filters={filters}
            onFiltersChange={setFilters}
            searchPlaceholder="名前で検索..."
            itemLabel="Credential"
            emptyMessage="Credential がありません。"
            disabled={isSubmitting}
            onSelect={handleLinkExisting}
            renderItem={(sub) => (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-medium text-gray-900 break-all">
                    {sub.name ?? <span className="text-gray-400 font-normal">名前未設定</span>}
                  </span>
                  <span className="text-xs text-gray-500 shrink-0">{sub.service.name}</span>
                  <span className="text-xs text-gray-400">{sub.keyType.name}</span>
                </div>
                <div className="flex items-center gap-3 mt-0.5">
                  {sub.ownerTeamName && (
                    <span className="text-xs text-gray-500">{sub.ownerTeamName}</span>
                  )}
                  <span className="text-xs text-gray-400">
                    {sub.locationCount} Location{sub.locationCount !== 1 ? 's' : ''}
                  </span>
                </div>
              </>
            )}
          />
        )
      ) : (
        <div className="p-5">
          <EnrichmentForm
            embedded
            onSubmit={handleEnrichSubmit}
            onCancel={handleClose}
            isSubmitting={enrichSubmitting}
            users={users}
            currentUserId={currentUserId}
          />
        </div>
      )}
    </Dialog>
  )
}
