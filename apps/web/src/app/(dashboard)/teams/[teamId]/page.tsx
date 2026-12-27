'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react'
import { usePermission } from '@/components/auth/permission-provider'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { mutateOrAlert } from '@/lib/api-error'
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
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  const fetchTeam = useCallback(async () => {
    setLoading(true)
    setLoadFailed(false)
    try {
      const res = await fetch(`/api/teams/${teamId}`)
      if (res.status === 404) {
        setTeam(null)
        return
      }
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setTeam(data.team)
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
    if (!confirm('このメンバーをチームから削除しますか?')) return

    setIsRemovingMember(true)
    try {
      const res = await mutateOrAlert(
        `/api/teams/${teamId}/members`,
        { method: 'DELETE', json: { userId } },
        'メンバーの削除に失敗しました',
      )
      if (!res) return
      await fetchTeam()
    } finally {
      setIsRemovingMember(false)
    }
  }

  function startEdit() {
    if (!team) return
    setEditName(team.name)
    setEditDescription(team.description ?? '')
    setIsEditing(true)
  }

  async function handleSave() {
    setIsSaving(true)
    try {
      const res = await mutateOrAlert(
        `/api/teams/${teamId}`,
        { method: 'PATCH', json: { name: editName, description: editDescription || null } },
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
      <div className="p-4 sm:p-8 max-w-4xl">
        <LoadingIndicator />
      </div>
    )
  }

  if (loadFailed) {
    return (
      <div className="p-4 sm:p-8 max-w-4xl">
        <LoadError onRetry={fetchTeam} />
      </div>
    )
  }

  if (!team) {
    return (
      <div className="p-4 sm:p-8 max-w-4xl">
        <p className="text-muted-foreground">チームが見つかりませんでした。</p>
        <Link href="/teams" className="text-sm text-blue-600 hover:underline mt-2 inline-block">
          チーム一覧に戻る
        </Link>
      </div>
    )
  }

  const canManageMembers = can('team', 'manage_members')

  return (
    <div className="p-4 sm:p-8 max-w-4xl">
      <div className="mb-6">
        <Link
          href="/teams"
          className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors mb-4"
        >
          <ArrowLeft className="w-4 h-4" />
          チーム一覧
        </Link>

        {isEditing ? (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1" htmlFor="team-name">
                チーム名
              </label>
              <input
                id="team-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full max-w-md text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
              />
            </div>
            <div>
              <label
                className="block text-xs font-medium text-gray-600 mb-1"
                htmlFor="team-description"
              >
                説明
              </label>
              <textarea
                id="team-description"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                className="w-full max-w-md text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 resize-none"
                rows={2}
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleSave}
                disabled={isSaving || !editName.trim()}
                className="text-sm px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
              >
                {isSaving ? '保存中...' : '保存'}
              </button>
              <button
                onClick={() => setIsEditing(false)}
                className="text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
              >
                キャンセル
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-2xl font-bold">{team.name}</h2>
              {team.description && (
                <p className="text-sm text-muted-foreground mt-1">{team.description}</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {can('team', 'update') && (
                <button
                  onClick={startEdit}
                  className="flex items-center gap-1 text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  編集
                </button>
              )}
              {can('team', 'delete') && (
                <button
                  onClick={handleDelete}
                  disabled={isDeleting}
                  className="flex items-center gap-1 text-sm px-3 py-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {isDeleting ? '削除中...' : '削除'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="mt-8">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-gray-900">
            メンバー ({team.members.length})
          </h3>
          {canManageMembers && (
            <button
              onClick={() => setAddDialogOpen(true)}
              className="flex items-center gap-1 text-sm px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              メンバーを追加
            </button>
          )}
        </div>

        <TeamMemberList
          members={team.members}
          onRemove={canManageMembers ? handleRemoveMember : undefined}
          isRemoving={isRemovingMember}
        />
      </div>

      <TeamSlackChannelsSection teamId={team.id} />

      <AddMemberDialog
        open={addDialogOpen}
        onClose={() => setAddDialogOpen(false)}
        onSubmit={handleAddMember}
        isSubmitting={isAddingMember}
        existingMemberIds={team.members.map((m) => m.userId)}
        users={users}
      />
    </div>
  )
}
