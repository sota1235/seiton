'use client'

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { Loader2, X, Search, Filter } from 'lucide-react'

const INTEGRATION_LABELS: Record<string, string> = {
  github: 'GitHub',
  aws: 'AWS',
  gcp: 'Google Cloud',
  other: 'Other',
}

type Tab = 'existing' | 'manual'

type LocationItem = {
  id: string
  identifier: string
  integrationType: string
  path: string
  lastSeenAt: string
  linkedCredentialCount: number
}

export type AddLocationDialogProps = {
  open: boolean
  onClose: () => void
  credentialId: string
  onLinked: () => void
}

export function AddLocationDialog({ open, onClose, credentialId, onLinked }: AddLocationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [tab, setTab] = useState<Tab>('existing')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Existing tab state
  const [locations, setLocations] = useState<LocationItem[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loadingLocations, setLoadingLocations] = useState(true)
  const [showUnlinkedOnly, setShowUnlinkedOnly] = useState(false)

  // Manual tab state
  const [identifier, setIdentifier] = useState('')
  const [integrationType, setIntegrationType] = useState('github')
  const [note, setNote] = useState('')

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

  const fetchLocations = useCallback(async (search: string, showLoading = true) => {
    if (showLoading) setLoadingLocations(true)
    try {
      const params = new URLSearchParams()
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

  const filteredLocations = useMemo(() => {
    if (!showUnlinkedOnly) return locations
    return locations.filter((loc) => loc.linkedCredentialCount === 0)
  }, [locations, showUnlinkedOnly])

  // ダイアログが開いたときのみフェッチ（タブ切替時は再フェッチしない）
  useEffect(() => {
    if (open) {
      isInitialLoad.current = true
      fetchLocations(searchQuery)
    }
    // searchQuery の変更はデバウンスで処理するため依存に含めない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fetchLocations])

  // searchQuery の変更はデバウンスして fetch（初回ロードはスキップ）
  useEffect(() => {
    if (isInitialLoad.current) {
      isInitialLoad.current = false
      return
    }
    if (!open || tab !== 'existing') return

    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => {
      fetchLocations(searchQuery, false)
    }, 300)

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
    }
  }, [searchQuery, open, tab, fetchLocations])

  function resetState() {
    setTab('existing')
    setSearchQuery('')
    setLocations([])
    setShowUnlinkedOnly(false)
    setIdentifier('')
    setIntegrationType('github')
    setNote('')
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
    try {
      const body: Record<string, string> = { identifier, integrationType }
      if (note) body.note = note

      const res = await fetch(`/api/inventory/credentials/${credentialId}/manual-locations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (res.ok) {
        onLinked()
        handleClose()
      }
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

          <div className="mb-3">
            <button
              type="button"
              onClick={() => setShowUnlinkedOnly((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border transition-colors ${
                showUnlinkedOnly
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'
              }`}
            >
              <Filter className="w-3 h-3" />
              未紐付けのみ
            </button>
          </div>

          <div className="max-h-64 overflow-y-auto space-y-1">
            {loadingLocations ? (
              <div className="flex items-center justify-center py-8 text-gray-400">
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                <span className="text-sm">読み込み中...</span>
              </div>
            ) : filteredLocations.length === 0 ? (
              <p className="text-sm text-gray-500 py-4 text-center">
                {showUnlinkedOnly ? '未紐付けの Location がありません。' : '該当する Location がありません。'}
              </p>
            ) : (
              filteredLocations.map((loc) => (
                <button
                  key={loc.id}
                  onClick={() => handleLinkExisting(loc.id)}
                  disabled={isSubmitting}
                  className="w-full text-left p-3 border rounded-md hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-400">
                      {INTEGRATION_LABELS[loc.integrationType] ?? loc.integrationType}
                    </span>
                    <span className="text-sm text-gray-900">{loc.identifier}</span>
                    {loc.linkedCredentialCount > 0 && (
                      <span className="text-xs px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-600">
                        {loc.linkedCredentialCount}件 紐付け済み
                      </span>
                    )}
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

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              インテグレーション <span className="text-red-500">*</span>
            </label>
            <select
              value={integrationType}
              onChange={(e) => setIntegrationType(e.target.value)}
              className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            >
              <option value="github">GitHub</option>
              <option value="aws">AWS</option>
              <option value="gcp">Google Cloud</option>
              <option value="other">Other</option>
            </select>
          </div>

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
              disabled={isSubmitting || !identifier.trim()}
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
