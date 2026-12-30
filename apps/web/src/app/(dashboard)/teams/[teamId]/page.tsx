'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { usePermission } from '@/components/auth/permission-provider'
import { BackLink } from '@/components/back-link'
import { ErrorBanner } from '@/components/error-banner'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Button } from '@/components/ui/button'
import { Page, PageHeader } from '@/components/ui/page'
import { Section, SectionCount } from '@/components/ui/section'
import { mutateOrAlert } from '@/lib/api-error'
import { TeamEditForm } from './components/team-edit-form'
import { TeamIssueLabelsSection } from './components/team-issue-labels-section'
import { TeamMemberList } from './components/team-member-list'
import { TeamSlackChannelsSection } from './components/team-slack-channels-section'
import { AddMemberDialog } from './components/add-member-dialog'
import type { TeamMember } from './components/team-member-list'
import type { OrganizationUser } from './components/add-member-dialog'

type TeamDetail = {
  id: string
  name: string
  description: string | null
  createdAt: string
  updatedAt: string
  members: TeamMember[]
}

export default function TeamDetailPage() {
  const params = useParams()
  const router = useRouter()
  const { can } = usePermission()
  const teamId = params.teamId as string

  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [team, setTeam] = useState<TeamDetail | null>(null)
  const [users, setUsers] = useState<OrganizationUser[]>([])
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [isAddingMember, setIsAddingMember] = useState(false)
  const [isRemovingMember, setIsRemovingMember] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  // 更新後の再取得では読み込み中の表示に切り替えない（編集中の入力が消えるため）
  const fetchTeam = useCallback(async () => {
    try {
      const res = await fetch(`/api/teams/${teamId}`)
      if (res.status === 404) {
        setTeam(null)
        setLoadFailed(false)
        return
      }
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setTeam(data.team)
      setLoadFailed(false)
    } catch (err) {
      console.error(err)
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [teamId])

  const fetchUsers = useCallback(async () => {
    try {
      const res = await fetch('/api/users')
      if (!res.ok) throw new Error('Failed to fetch users')
      const data = await res.json()
      setUsers(data.items)
    } catch (err) {
      console.error(err)
    }
  }, [])

  useEffect(() => {
    fetchTeam()
    fetchUsers()
  }, [fetchTeam, fetchUsers])

  async function handleAddMember(userId: string) {
    setIsAddingMember(true)
    try {
      const res = await mutateOrAlert(
        `/api/teams/${teamId}/members`,
        { method: 'POST', json: { userId } },
        'メンバーの追加に失敗しました',
      )
      if (!res) return
      setAddDialogOpen(false)
      await fetchTeam()
    } finally {
      setIsAddingMember(false)
    }
  }

  async function handleRemoveMember(userId: string) {
    if (!confirm('このメンバーをチームから外しますか?')) return

    setIsRemovingMember(true)
    try {
      const res = await mutateOrAlert(
        `/api/teams/${teamId}/members`,
        { method: 'DELETE', json: { userId } },
        'メンバーをチームから外せませんでした',
      )
      if (!res) return
      await fetchTeam()
    } finally {
      setIsRemovingMember(false)
    }
  }

  async function handleSave(updates: { name: string; description: string | null }) {
    setIsSaving(true)
    try {
      const res = await mutateOrAlert(
        `/api/teams/${teamId}`,
        { method: 'PATCH', json: updates },
        'チームの更新に失敗しました',
      )
      if (!res) return
      setIsEditing(false)
      await fetchTeam()
    } finally {
      setIsSaving(false)
    }
  }

  async function handleDelete() {
    if (!confirm('このチームを削除しますか? この操作は取り消せません。')) return

    setIsDeleting(true)
    try {
      const res = await mutateOrAlert(`/api/teams/${teamId}`, { method: 'DELETE' }, 'チームの削除に失敗しました')
      if (!res) return
      router.push('/teams')
    } finally {
      setIsDeleting(false)
    }
  }

  if (loading) {
    return (
      <Page>
        <LoadingIndicator />
      </Page>
    )
  }

  if (loadFailed && !team) {
    return (
      <Page>
        <TeamsBackLink />
        <LoadError
          onRetry={() => {
            setLoading(true)
            fetchTeam()
          }}
        />
      </Page>
    )
  }

  if (!team) {
    return (
      <Page>
        <TeamsBackLink />
        <p className="text-muted-foreground">チームが見つかりませんでした。</p>
      </Page>
    )
  }

  const canManageMembers = can('team', 'manage_members')

  return (
    <Page>
      <TeamsBackLink />

      <PageHeader
        title={team.name}
        actions={
          <>
            {can('team', 'update') && !isEditing && <Button onClick={() => setIsEditing(true)}>編集する</Button>}
            {can('team', 'delete') && (
              <Button variant="danger" onClick={handleDelete} busy={isDeleting} busyLabel="削除中...">
                削除する
              </Button>
            )}
          </>
        }
      />

      {loadFailed && (
        <ErrorBanner message="最新の内容を取得できませんでした。ページを読み込み直してください。" className="mb-4" />
      )}

      <div className="space-y-6">
        {isEditing ? (
          <TeamEditForm
            team={team}
            onSubmit={handleSave}
            onCancel={() => setIsEditing(false)}
            isSubmitting={isSaving}
          />
        ) : (
          team.description && (
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{team.description}</p>
          )
        )}

        <Section
          title={
            <>
              メンバー
              {team.members.length > 0 && <SectionCount count={team.members.length} />}
            </>
          }
          actions={
            canManageMembers && (
              <Button size="sm" icon={<Plus />} onClick={() => setAddDialogOpen(true)}>
                メンバーを追加
              </Button>
            )
          }
        >
          <TeamMemberList
            members={team.members}
            onRemove={canManageMembers ? handleRemoveMember : undefined}
            isRemoving={isRemovingMember}
          />
        </Section>

        <TeamSlackChannelsSection teamId={team.id} />

        <TeamIssueLabelsSection teamId={team.id} />
      </div>

      <AddMemberDialog
        open={addDialogOpen}
        onClose={() => setAddDialogOpen(false)}
        onSubmit={handleAddMember}
        isSubmitting={isAddingMember}
        existingMemberIds={team.members.map((m) => m.userId)}
        users={users}
      />
    </Page>
  )
}

function TeamsBackLink() {
  return <BackLink path="/teams">Teams に戻る</BackLink>
}
