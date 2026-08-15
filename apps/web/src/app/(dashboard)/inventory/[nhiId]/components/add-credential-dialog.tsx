'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { Loader2, X, Search } from 'lucide-react'
import { toManualPermissions } from '@seiton/shared'
import { EnrichmentForm } from './enrichment-form'
import type { EnrichmentFormData } from './enrichment-form'

type Tab = 'existing' | 'new'

type CredentialSearchResult = {
  id: string
  service: { id: string; name: string }
  keyType: { id: string; name: string }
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
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [tab, setTab] = useState<Tab>('existing')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Existing tab state
  const [credentials, setCredentials] = useState<CredentialSearchResult[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loadingCredentials, setLoadingCredentials] = useState(true)

  // New tab state
  const [enrichSubmitting, setEnrichSubmitting] = useState(false)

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

  const fetchCredentials = useCallback(async (search: string, showLoading = true) => {
    if (showLoading) setLoadingCredentials(true)
    try {
      const params = new URLSearchParams({ status: 'active' })
      if (search) params.set('search', search)
      const res = await fetch(`/api/inventory/credentials?${params}`)
      if (res.ok) {
        const data = await res.json()
        setCredentials(data.items ?? [])
      }
    } catch (err) {
      console.error(err)
    } finally {
      setLoadingCredentials(false)
    }
  }, [])

  useEffect(() => {
    if (open) {
      isInitialLoad.current = true
      fetchCredentials(searchQuery)
    }
    // searchQuery の変更はデバウンスで処理するため依存に含めない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fetchCredentials])

  useEffect(() => {
    if (isInitialLoad.current) {
      isInitialLoad.current = false
      return
    }
    if (!open || tab !== 'existing') return

    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => {
      fetchCredentials(searchQuery, false)
    }, 300)

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
    }
  }, [searchQuery, open, tab, fetchCredentials])

  function resetState() {
    setTab('existing')
    setSearchQuery('')
    setCredentials([])
    setIsSubmitting(false)
    setEnrichSubmitting(false)
    setLoadingCredentials(true)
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
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-lg">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">Credential を登録</h3>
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
        <div className="p-5">
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full text-sm border rounded-md pl-9 pr-3 py-1.5 bg-white text-gray-700"
              placeholder="サービス名で検索..."
            />
          </div>

          <div className="max-h-64 overflow-y-auto space-y-1">
            {loadingCredentials ? (
              <div className="flex items-center justify-center py-8 text-gray-400">
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                <span className="text-sm">読み込み中...</span>
              </div>
            ) : credentials.length === 0 ? (
              <p className="text-sm text-gray-500 py-4 text-center">
                {searchQuery ? '該当する Credential がありません。' : 'Credential がありません。'}
              </p>
            ) : (
              credentials.map((sub) => (
                <button
                  key={sub.id}
                  onClick={() => handleLinkExisting(sub.id)}
                  disabled={isSubmitting}
                  className="w-full text-left p-3 border rounded-md hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-gray-900">{sub.service.name}</span>
                    <span className="text-xs text-gray-400">
                      {sub.keyType.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-0.5">
                    {sub.ownerTeamName && (
                      <span className="text-xs text-gray-500">{sub.ownerTeamName}</span>
                    )}
                    <span className="text-xs text-gray-400">
                      {sub.locationCount} Location{sub.locationCount !== 1 ? 's' : ''}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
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
    </dialog>
  )
}
