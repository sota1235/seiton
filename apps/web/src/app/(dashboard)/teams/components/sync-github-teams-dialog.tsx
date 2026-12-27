'use client'

import { useState, useEffect } from 'react'
import { Check } from 'lucide-react'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/dialog'
import { FormFooter } from '@/components/form-footer'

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
    <Dialog
      open={open}
      onClose={handleClose}
      title={step === 'select' ? 'GitHub からチームを同期' : '同期結果'}
      className="max-w-lg"
    >

      <div className="p-5">
        {step === 'select' && (
          <>
            {fetchLoading && (
              <LoadingIndicator label="GitHub チームを取得中..." className="py-8" />
            )}

            {fetchError && (
              <div className="py-8 text-center">
                <p className="text-sm text-danger mb-3">{fetchError}</p>
                <Button onClick={fetchGitHubTeams}>再試行する</Button>
              </div>
            )}

            {!fetchLoading && !fetchError && gitHubTeams.length === 0 && (
              <p className="text-sm text-muted-foreground py-8 text-center">
                GitHub Organization にチームが見つかりませんでした
              </p>
            )}

            {!fetchLoading && !fetchError && gitHubTeams.length > 0 && (
              <div className="space-y-4">
                {/* Mode selection */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-muted-foreground">同期モード</label>
                  <div className="flex gap-4">
                    <label className="flex items-center gap-1.5 text-sm text-foreground cursor-pointer">
                      <input
                        type="radio"
                        name="syncMode"
                        checked={mode === 'all'}
                        onChange={() => setMode('all')}
                        className="accent-primary"
                      />
                      すべて同期
                    </label>
                    <label className="flex items-center gap-1.5 text-sm text-foreground cursor-pointer">
                      <input
                        type="radio"
                        name="syncMode"
                        checked={mode === 'selected'}
                        onChange={() => setMode('selected')}
                        className="accent-primary"
                      />
                      選択して同期
                    </label>
                  </div>
                </div>

                {/* Team list */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-muted-foreground">
                      GitHub チーム（{gitHubTeams.length}件）
                    </label>
                    {mode === 'selected' && (
                      <Button size="sm" onClick={toggleAll}>
                        {selectedNames.size === gitHubTeams.length ? 'すべて解除' : 'すべて選択'}
                      </Button>
                    )}
                  </div>
                  <div className="border rounded-md max-h-64 overflow-y-auto divide-y">
                    {gitHubTeams.map((team) => (
                      <label
                        key={team.name}
                        className={`flex items-start gap-3 px-3 py-2.5 text-sm ${
                          mode === 'selected' ? 'cursor-pointer hover:bg-muted/50' : ''
                        }`}
                      >
                        {mode === 'selected' && (
                          <input
                            type="checkbox"
                            checked={selectedNames.has(team.name)}
                            onChange={() => toggleTeam(team.name)}
                            className="mt-0.5 accent-primary"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="font-medium text-foreground">{team.name}</div>
                          {team.description && (
                            <div className="text-xs text-muted-foreground mt-0.5 truncate">
                              {team.description}
                            </div>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                {syncError && (
                  <p className="text-xs text-danger">{syncError}</p>
                )}

                {/* Actions */}
                <FormFooter
                  onCancel={handleClose}
                  onSubmit={handleSync}
                  submitLabel={
                    mode === 'all'
                      ? `${gitHubTeams.length}件を同期する`
                      : `${selectedNames.size}件を同期する`
                  }
                  busyLabel="同期中..."
                  isSubmitting={isSyncing}
                  disabled={!canSync}
                  className="pt-2"
                />
              </div>
            )}
          </>
        )}

        {step === 'result' && syncResult && (
          <div className="space-y-4">
            <p className="text-sm">
              {syncResult.created} 件のチームを作成しました。
              {syncResult.skipped > 0 && `${syncResult.skipped} 件は同じ名前のチームがあるため、作成していません。`}
            </p>

            {/* Created teams */}
            {syncResult.createdTeams.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">作成したチーム</label>
                <div className="border rounded-md max-h-40 overflow-y-auto divide-y">
                  {syncResult.createdTeams.map((team) => (
                    <div key={team.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                      <Check className="w-3.5 h-3.5 text-success shrink-0" />
                      <span className="text-foreground">{team.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Skipped teams */}
            {syncResult.skippedTeams.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">作成しなかったチーム</label>
                <div className="border rounded-md max-h-40 overflow-y-auto divide-y">
                  {syncResult.skippedTeams.map((name) => (
                    <div key={name} className="px-3 py-2 text-sm text-muted-foreground">
                      {name}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Close button */}
            <div className="flex justify-end pt-2">
              <Button onClick={handleClose}>閉じる</Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}
