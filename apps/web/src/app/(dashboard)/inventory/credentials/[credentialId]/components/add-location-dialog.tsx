'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { Search } from 'lucide-react'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { LoadingIndicator } from '@/components/loading-indicator'
import { ManualLocationFields, useManualLocationForm } from '../../../components/manual-location-fields'

type Tab = 'existing' | 'manual'

type UnlinkedLocation = {
  id: string
  identifier: string
  service: { id: string; name: string }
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

  // Existing tab state
  const [locations, setLocations] = useState<UnlinkedLocation[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loadingLocations, setLoadingLocations] = useState(true)

  // Manual tab state（タブを切り替えても入力を保持するためダイアログ側で持つ）
  const manualForm = useManualLocationForm(open)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isInitialLoad = useRef(true)

  const fetchUnlinkedLocations = useCallback(async (search: string, showLoading = true) => {
    if (showLoading) setLoadingLocations(true)
    try {
      const params = new URLSearchParams({ linkStatus: 'unlinked' })
      if (search) params.set('search', search)
      const res = await fetch(`/api/inventory/locations?${params}`)
      if (res.ok) {
        const data = await res.json()
        setLocations(data.items ?? [])
      }
    } catch (err) {
      console.error(err)
    } finally {
      setLoadingLocations(false)
    }
  }, [])

  // ダイアログが開いたときのみフェッチ（タブ切替時は再フェッチしない）
  // サービス / タイプの選択肢は useLocationOptions が open に連動してフェッチする
  useEffect(() => {
    if (open) {
      isInitialLoad.current = true
      fetchUnlinkedLocations(searchQuery)
    }
    // searchQuery の変更はデバウンスで処理するため依存に含めない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fetchUnlinkedLocations])

  // searchQuery の変更はデバウンスして fetch（初回ロードはスキップ）
  useEffect(() => {
    if (isInitialLoad.current) {
      isInitialLoad.current = false
      return
    }
    if (!open || tab !== 'existing') return

    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => {
      fetchUnlinkedLocations(searchQuery, false)
    }, 300)

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
    }
  }, [searchQuery, open, tab, fetchUnlinkedLocations])

  function resetState() {
    setTab('existing')
    setSearchQuery('')
    setLocations([])
    manualForm.reset()
    setSubmitError(null)
    setIsSubmitting(false)
    setLoadingLocations(true)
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
        <div className="p-5">
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full text-sm border rounded-md pl-9 pr-3 py-1.5 bg-white text-gray-700"
              placeholder="識別子で検索..."
            />
          </div>

          <div className="max-h-64 overflow-y-auto space-y-1">
            {loadingLocations ? (
              <LoadingIndicator className="py-8 text-sm text-gray-400" />
            ) : locations.length === 0 ? (
              <p className="text-sm text-gray-500 py-4 text-center">
                未リンクの Location がありません。
              </p>
            ) : (
              locations.map((loc) => (
                <button
                  key={loc.id}
                  onClick={() => handleLinkExisting(loc.id)}
                  disabled={isSubmitting}
                  className="w-full text-left p-3 border rounded-md hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-400">{loc.service.name}</span>
                    <span className="text-sm text-gray-900">{loc.identifier}</span>
                  </div>
                  {loc.path && (
                    <span className="text-xs text-gray-400 font-mono truncate block mt-0.5">
                      {loc.path}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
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
