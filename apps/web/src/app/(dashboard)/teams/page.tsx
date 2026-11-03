'use client'

import { useEffect, useState, useCallback } from 'react'
import { Plus, RefreshCw } from 'lucide-react'
import { LoadingIndicator } from '@/components/loading-indicator'
import { mutateOrAlert } from '@/lib/api-error'
import { TeamTable } from './components/team-table'
import { CreateTeamDialog } from './components/create-team-dialog'
import { SyncGitHubTeamsDialog } from './components/sync-github-teams-dialog'
import type { TeamItem } from './components/team-table'

export default function TeamsPage() {
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<TeamItem[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [syncDialogOpen, setSyncDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const fetchTeams = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/teams')
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setItems(data.items)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchTeams()
  }, [fetchTeams])

  async function handleCreate(data: { name: string; description: string }) {
    setIsSubmitting(true)
    try {
      const res = await mutateOrAlert('/api/teams', { method: 'POST', json: data }, 'チームの作成に失敗しました')
      if (!res) return
      setDialogOpen(false)
      await fetchTeams()
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="p-4 sm:p-8 max-w-4xl">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold">Teams</h2>
          <p className="text-sm text-muted-foreground mt-1">
            チームの管理
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setSyncDialogOpen(true)}
            className="flex items-center gap-1.5 text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            GitHub から同期
          </button>
          <button
            onClick={() => setDialogOpen(true)}
            className="flex items-center gap-1.5 text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            チームを作成
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingIndicator />
      ) : (
        <TeamTable items={items} />
      )}

      <CreateTeamDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSubmit={handleCreate}
        isSubmitting={isSubmitting}
      />

      <SyncGitHubTeamsDialog
        open={syncDialogOpen}
        onClose={() => setSyncDialogOpen(false)}
        onSynced={fetchTeams}
      />
    </div>
  )
}
