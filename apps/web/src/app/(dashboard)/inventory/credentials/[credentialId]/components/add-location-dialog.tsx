'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import {
  EMPTY_LINK_CANDIDATE_FILTERS,
  LinkCandidatePicker,
  type LinkCandidateFilters,
} from '../../../components/link-candidate-picker'
import { ManualLocationFields, useManualLocationForm } from '../../../components/manual-location-fields'

type Tab = 'existing' | 'manual'

type UnlinkedLocation = {
  id: string
  identifier: string
  service: { id: string; name: string }
  type: { id: string; name: string }
  path: string
  lastSeenAt: string
}

export type AddLocationDialogProps = {
  open: boolean
  onClose: () => void
  credentialId: string
  onLinked: () => void
}

export function AddLocationDialog({ open, onClose, credentialId, onLinked }: AddLocationDialogProps) {
  const [tab, setTab] = useState<Tab>('existing')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Existing tab state（タブを切り替えても絞り込みを保持するためダイアログ側で持つ）
  const [filters, setFilters] = useState<LinkCandidateFilters>(EMPTY_LINK_CANDIDATE_FILTERS)

  // Manual tab state（タブを切り替えても入力を保持するためダイアログ側で持つ）
  const manualForm = useManualLocationForm(open)
  const [submitError, setSubmitError] = useState<string | null>(null)

  function resetState() {
    setTab('existing')
    setFilters(EMPTY_LINK_CANDIDATE_FILTERS)
    manualForm.reset()
    setSubmitError(null)
    setIsSubmitting(false)
  }

  function handleClose() {
    resetState()
    onClose()
  }

  async function handleLinkExisting(locationId: string) {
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

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault()
    setIsSubmitting(true)
    setSubmitError(null)
    try {
      const { identifier, serviceId, typeId, note, adminUserIds } = manualForm.values
      const body: Record<string, unknown> = { identifier, serviceId, typeId }
      if (note) body.note = note
      // 未確定（ユーザー一覧の取得前・取得失敗）のときは送らず、作成者を管理者にする
      if (adminUserIds) body.adminUserIds = adminUserIds

      const res = await fetch(`/api/inventory/credentials/${credentialId}/manual-locations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (res.ok) {
        onLinked()
        handleClose()
      } else {
        // 失敗時は入力を保持したままサーバーのエラーメッセージを表示する
        const data = await res.json().catch(() => ({}))
        setSubmitError(typeof data.error === 'string' ? data.error : '追加に失敗しました。')
      }
    } catch (err) {
      console.error(err)
      setSubmitError('追加に失敗しました。通信環境を確認して再度お試しください。')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} title="Location を追加" className="max-w-lg">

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
          既存の Location を選択
        </button>
        <button
          onClick={() => setTab('manual')}
          className={`flex-1 text-sm py-2.5 text-center transition-colors ${
            tab === 'manual'
              ? 'text-gray-900 border-b-2 border-gray-900 font-medium'
              : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          手動で追加
        </button>
      </div>

      {tab === 'existing' ? (
        open && (
          <LinkCandidatePicker<UnlinkedLocation>
            endpoint="/api/inventory/locations?linkStatus=unlinked"
            typeParam="typeId"
            typeLabel="タイプ"
            services={manualForm.fields.services}
            filters={filters}
            onFiltersChange={setFilters}
            searchPlaceholder="識別子で検索..."
            itemLabel="Location"
            emptyMessage="未リンクの Location がありません。"
            disabled={isSubmitting}
            onSelect={handleLinkExisting}
            renderItem={(loc) => (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm text-gray-900 break-all">{loc.identifier}</span>
                  <span className="text-xs text-gray-500 shrink-0">{loc.service.name}</span>
                  <span className="text-xs text-gray-400">{loc.type.name}</span>
                </div>
                {loc.path && (
                  <span className="text-xs text-gray-400 font-mono truncate block mt-0.5">
                    {loc.path}
                  </span>
                )}
              </>
            )}
          />
        )
      ) : (
        <form onSubmit={handleManualSubmit} className="p-5 space-y-4">
          {submitError && <ErrorBanner message={submitError} />}

          <ManualLocationFields form={manualForm} />

          <FormFooter
            onCancel={handleClose}
            submitLabel="追加する"
            busyLabel="追加中..."
            isSubmitting={isSubmitting}
            disabled={!manualForm.isComplete}
            className="pt-2"
          />
        </form>
      )}
    </Dialog>
  )
}
