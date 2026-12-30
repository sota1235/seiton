'use client'

import { useState } from 'react'
import { apiErrorMessage } from '@/lib/api-error'
import { Dialog } from '@/components/dialog'
import { Tabs } from '@/components/ui/tabs'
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
  name: string | null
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
    setSubmitError(null)
    try {
      const res = await fetch(`/api/inventory/credentials/${credentialId}/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId }),
      })
      if (res.ok) {
        onLinked()
        handleClose()
      } else {
        setSubmitError(await apiErrorMessage(res, '紐付けに失敗しました。時間をおいて再度お試しください。'))
      }
    } catch (err) {
      console.error(err)
      setSubmitError('紐付けに失敗しました。時間をおいて再度お試しください。')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault()
    setIsSubmitting(true)
    setSubmitError(null)
    try {
      const { name, identifier, serviceId, typeId, note, adminUserIds } = manualForm.values
      const body: Record<string, unknown> = { identifier, serviceId, typeId }
      if (name.trim()) body.name = name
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
      <Tabs
        label="Location の選び方"
        value={tab}
        onChange={(next) => {
          setTab(next)
          setSubmitError(null)
        }}
        tabs={[
          { value: 'existing', label: '既存の Location' },
          { value: 'manual', label: '新しい Location' },
        ]}
        className="px-2"
      />

      {submitError && <ErrorBanner message={submitError} className="mx-5 mt-5" />}

      {tab === 'existing' ? (
        open && (
          <LinkCandidatePicker<UnlinkedLocation>
            endpoint="/api/inventory/locations?linkStatus=unlinked"
            typeFilter={{ param: 'typeId', label: 'タイプ', services: manualForm.fields.services }}
            filters={filters}
            onFiltersChange={setFilters}
            searchPlaceholder="名前か識別子で検索..."
            itemLabel="Location"
            emptyMessage="未リンクの Location がありません。"
            disabled={isSubmitting}
            onSelect={(location) => handleLinkExisting(location.id)}
            renderItem={(loc) => (
              <>
                <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                  <span className="text-sm [overflow-wrap:anywhere]">{loc.name ?? loc.identifier}</span>
                  {loc.name && (
                    <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{loc.identifier}</span>
                  )}
                  <span className="text-xs text-muted-foreground shrink-0">{loc.service.name}</span>
                  <span className="text-xs text-muted-foreground">{loc.type.name}</span>
                </div>
                {loc.path && (
                  <span className="text-xs text-muted-foreground font-mono truncate block mt-0.5">
                    {loc.path}
                  </span>
                )}
              </>
            )}
          />
        )
      ) : (
        <form onSubmit={handleManualSubmit} className="p-5 space-y-4">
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
