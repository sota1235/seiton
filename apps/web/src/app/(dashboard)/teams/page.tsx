'use client'

import { useEffect, useState, useCallback } from 'react'
import { Plus, RefreshCw } from 'lucide-react'
import { usePermission } from '@/components/auth/permission-provider'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Button } from '@/components/ui/button'
import { Page, PageHeader } from '@/components/ui/page'
import { mutateOrAlert } from '@/lib/api-error'
import { TeamTable } from './components/team-table'
import { CreateTeamDialog } from './components/create-team-dialog'
import { SyncGitHubTeamsDialog } from './components/sync-github-teams-dialog'
import type { TeamItem } from './components/team-table'

export default function TeamsPage() {
  const { can } = usePermission()
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [items, setItems] = useState<TeamItem[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [syncDialogOpen, setSyncDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const fetchTeams = useCallback(async () => {
    setLoading(true)
    setLoadFailed(false)
    try {
      const res = await fetch('/api/teams')
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setItems(data.items)
    } catch (err) {
      console.error(err)
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchTeams()
  }, [fetchTeams])

  async function handleCreate(data: { name: string; description: string }): Promise<boolean> {
    setIsSubmitting(true)
    try {
      const res = await mutateOrAlert('/api/teams', { method: 'POST', json: data }, 'チームの作成に失敗しました')
      if (!res) return false
      setDialogOpen(false)
      await fetchTeams()
      return true
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Page>
      <PageHeader
        title="Teams"
        actions={
          can('team', 'create') && (
            <>
              <Button icon={<RefreshCw />} onClick={() => setSyncDialogOpen(true)}>
                GitHub から同期
              </Button>
              <Button variant="primary" icon={<Plus />} onClick={() => setDialogOpen(true)}>
                チームを作成
              </Button>
            </>
          )
        }
      />

      {loading ? (
        <LoadingIndicator />
      ) : loadFailed ? (
        <LoadError onRetry={fetchTeams} />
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
    </Page>
  )
}
