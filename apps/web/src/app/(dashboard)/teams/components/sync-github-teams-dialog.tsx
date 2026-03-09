'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { Loader2, X, Check } from 'lucide-react'

type GitHubTeam = {
  name: string
  description: string | null
}

type SyncResult = {
  created: number
  skipped: number
  createdTeams: { id: string; name: string }[]
  skippedTeams: string[]
}

export type SyncGitHubTeamsDialogProps = {
  open: boolean
  onClose: () => void
  onSynced: () => void
}

type Step = 'select' | 'result'

export function SyncGitHubTeamsDialog({ open, onClose, onSynced }: SyncGitHubTeamsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [step, setStep] = useState<Step>('select')
  const [gitHubTeams, setGitHubTeams] = useState<GitHubTeam[]>([])
  const [fetchLoading, setFetchLoading] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [mode, setMode] = useState<'all' | 'selected'>('all')
  const [selectedNames, setSelectedNames] = useState<Set<string>>(new Set())
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null)

  // Dialog open/close management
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
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  // Fetch GitHub teams when dialog opens
  useEffect(() => {
    if (!open) return
    fetchGitHubTeams()
  }, [open])

  async function fetchGitHubTeams() {
    setFetchLoading(true)
    setFetchError(null)
    try {
      const res = await fetch('/api/teams/sync-github')
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error ?? 'GitHub チームの取得に失敗しました')
      }
      const data = await res.json()
      setGitHubTeams(data.teams)
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'GitHub チームの取得に失敗しました')
    } finally {
      setFetchLoading(false)
    }
  }

  function handleClose() {
    if (syncResult) {
      onSynced()
    }
    setStep('select')
    setGitHubTeams([])
    setFetchError(null)
    setMode('all')
    setSelectedNames(new Set())
    setSyncError(null)
    setSyncResult(null)
    onClose()
  }

  function toggleTeam(name: string) {
    setSelectedNames((prev) => {
      const next = new Set(prev)
      if (next.has(name)) {
        next.delete(name)
      } else {
        next.add(name)
      }
      return next
    })
  }

  function toggleAll() {
    if (selectedNames.size === gitHubTeams.length) {
      setSelectedNames(new Set())
    } else {
      setSelectedNames(new Set(gitHubTeams.map((t) => t.name)))
    }
  }

  async function handleSync() {
    setIsSyncing(true)
    setSyncError(null)
    try {
      const body = mode === 'all'
        ? { mode: 'all' as const }
        : { mode: 'selected' as const, teamNames: Array.from(selectedNames) }

      const res = await fetch('/api/teams/sync-github', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error ?? '同期に失敗しました')
      }

      const result: SyncResult = await res.json()
      setSyncResult(result)
      setStep('result')
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : '同期に失敗しました')
    } finally {
      setIsSyncing(false)
    }
  }

  const canSync = mode === 'all' || selectedNames.size > 0

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-lg">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">
          {step === 'select' ? 'GitHub からチームを同期' : '同期結果'}
        </h3>
        <button
          onClick={handleClose}
          className="text-gray-400 hover:text-gray-600 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5">
        {step === 'select' && (
          <>
            {fetchLoading && (
              <div className="flex items-center justify-center py-8 text-gray-500">
                <Loader2 className="w-5 h-5 animate-spin mr-2" />
                <span className="text-sm">GitHub チームを取得中...</span>
              </div>
            )}

            {fetchError && (
              <div className="py-8 text-center">
                <p className="text-sm text-red-600 mb-3">{fetchError}</p>
                <button
                  onClick={fetchGitHubTeams}
                  className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  再試行
                </button>
              </div>
            )}

            {!fetchLoading && !fetchError && gitHubTeams.length === 0 && (
              <p className="text-sm text-gray-500 py-8 text-center">
                GitHub Organization にチームが見つかりませんでした
              </p>
            )}

            {!fetchLoading && !fetchError && gitHubTeams.length > 0 && (
              <div className="space-y-4">
                {/* Mode selection */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-gray-600">同期モード</label>
                  <div className="flex gap-4">
                    <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
                      <input
                        type="radio"
                        name="syncMode"
                        checked={mode === 'all'}
                        onChange={() => setMode('all')}
                        className="accent-gray-900"
                      />
                      すべて同期
                    </label>
                    <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
                      <input
                        type="radio"
                        name="syncMode"
                        checked={mode === 'selected'}
                        onChange={() => setMode('selected')}
                        className="accent-gray-900"
                      />
                      選択して同期
                    </label>
                  </div>
                </div>

                {/* Team list */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-gray-600">
                      GitHub チーム（{gitHubTeams.length}件）
                    </label>
                    {mode === 'selected' && (
                      <button
                        type="button"
                        onClick={toggleAll}
                        className="text-xs text-blue-600 hover:underline"
                      >
                        {selectedNames.size === gitHubTeams.length ? 'すべて解除' : 'すべて選択'}
                      </button>
                    )}
                  </div>
                  <div className="border rounded-md max-h-64 overflow-y-auto divide-y">
                    {gitHubTeams.map((team) => (
                      <label
                        key={team.name}
                        className={`flex items-start gap-3 px-3 py-2.5 text-sm ${
                          mode === 'selected' ? 'cursor-pointer hover:bg-gray-50' : ''
                        }`}
                      >
                        {mode === 'selected' && (
                          <input
                            type="checkbox"
                            checked={selectedNames.has(team.name)}
                            onChange={() => toggleTeam(team.name)}
                            className="mt-0.5 accent-gray-900"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="font-medium text-gray-900">{team.name}</div>
                          {team.description && (
                            <div className="text-xs text-gray-500 mt-0.5 truncate">
                              {team.description}
                            </div>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                {syncError && (
                  <p className="text-xs text-red-600">{syncError}</p>
                )}

                {/* Actions */}
                <div className="flex items-center gap-2 justify-end pt-2">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    onClick={handleSync}
                    disabled={isSyncing || !canSync}
                    className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
                  >
                    {isSyncing ? (
                      <span className="flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        同期中...
                      </span>
                    ) : (
                      mode === 'all'
                        ? `${gitHubTeams.length}件を同期する`
                        : `${selectedNames.size}件を同期する`
                    )}
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {step === 'result' && syncResult && (
          <div className="space-y-4">
            {/* Summary */}
            <div className="flex gap-4">
              <div className="flex-1 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-center">
                <div className="text-2xl font-bold text-green-700">{syncResult.created}</div>
                <div className="text-xs text-green-600 mt-0.5">作成</div>
              </div>
              <div className="flex-1 rounded-md border border-gray-200 bg-gray-50 px-4 py-3 text-center">
                <div className="text-2xl font-bold text-gray-600">{syncResult.skipped}</div>
                <div className="text-xs text-gray-500 mt-0.5">スキップ（既存）</div>
              </div>
            </div>

            {/* Created teams */}
            {syncResult.createdTeams.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">作成されたチーム</label>
                <div className="border rounded-md max-h-40 overflow-y-auto divide-y">
                  {syncResult.createdTeams.map((team) => (
                    <div key={team.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                      <Check className="w-3.5 h-3.5 text-green-600 shrink-0" />
                      <span className="text-gray-900">{team.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Skipped teams */}
            {syncResult.skippedTeams.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">スキップされたチーム（既に存在）</label>
                <div className="border rounded-md max-h-40 overflow-y-auto divide-y">
                  {syncResult.skippedTeams.map((name) => (
                    <div key={name} className="px-3 py-2 text-sm text-gray-500">
                      {name}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Close button */}
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
              >
                閉じる
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  )
}
