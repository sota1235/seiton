'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { Loader2, X, Search } from 'lucide-react'
import { usePermission } from '@/components/auth/permission-provider'
import { ServiceTypeSelect } from '@/components/service-type-select'
import { useLocationOptions } from '@/hooks/use-service-options'
import { useAdminSelection } from '@/hooks/use-organization-users'
import { AdminSelectField } from '../../../components/admin-select-field'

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
  const dialogRef = useRef<HTMLDialogElement>(null)
  const { can } = usePermission()
  const [tab, setTab] = useState<Tab>('existing')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Existing tab state
  const [locations, setLocations] = useState<UnlinkedLocation[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loadingLocations, setLoadingLocations] = useState(true)

  // Manual tab state
  const [identifier, setIdentifier] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [typeId, setTypeId] = useState('')
  const [note, setNote] = useState('')
  const { services, reload: reloadOptions } = useLocationOptions(open)
  const { users, currentUserId, adminUserIds, setAdminUserIds, usersError } = useAdminSelection(open)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isInitialLoad = useRef(true)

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
    handleClose()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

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
    setIdentifier('')
    setServiceId('')
    setTypeId('')
    setNote('')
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
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-lg">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">Location を追加</h3>
        <button
          onClick={handleClose}
          className="text-gray-400 hover:text-gray-600 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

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
              <div className="flex items-center justify-center py-8 text-gray-400">
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                <span className="text-sm">読み込み中...</span>
              </div>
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
          {submitError && (
            <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {submitError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              識別子 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={500}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
              placeholder="例: ghp_****abcd"
            />
          </div>

          <ServiceTypeSelect
            services={services}
            serviceId={serviceId}
            typeId={typeId}
            onChange={(svc, type) => {
              setServiceId(svc)
              setTypeId(type)
            }}
            canCreate={can('settings', 'create')}
            createServicePath="/api/settings/services"
            createTypePath={(svc) => `/api/settings/services/${svc}/location-types`}
            onOptionsReload={reloadOptions}
            typeLabel="タイプ"
          />

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Note</label>
            <textarea
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 resize-none"
              rows={3}
              placeholder="メモ（任意）"
            />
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
              onClick={handleClose}
              className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !identifier.trim() || !serviceId || !typeId}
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
      )}
    </dialog>
  )
}
