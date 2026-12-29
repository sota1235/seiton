'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { mutateOrAlert } from '@/lib/api-error'
import { BackLink } from '@/components/back-link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Page, PageHeader } from '@/components/ui/page'
import { ErrorBanner } from '@/components/error-banner'
import { LoadError } from '@/components/load-error'
import { Section } from '@/components/ui/section'
import { LoadingIndicator } from '@/components/loading-indicator'
import { AuditHistorySection, type AuditLogEntry } from '../../inventory/components/audit-history-section'
import { NoteEditForm } from './components/note-edit-form'
import { NoteInfoSection } from './components/note-info-section'
import { NoteBodySection } from './components/note-body-section'
import { NoteCredentialTable } from './components/note-credential-table'
import { ManagedBadge } from '@/components/managed-badge'
import { MultiSelectPickerDialog } from '@/components/multi-select-picker-dialog'
import { AddAdminDialog, type OrganizationUser } from '../../inventory/components/add-admin-dialog'
import { AdminListSection } from '../../inventory/components/admin-list-section'
import type { NoteUpdate, TeamOption } from './components/note-edit-form'
import type { NoteCredentialRow } from './components/note-credential-table'
import type { PickerCandidate } from '@/components/multi-select-picker-dialog'

type NoteDetail = {
  id: string
  title: string
  description: string | null
  body: string | null
  category: string
  status: string
  systemKey: string | null
  ownerTeam: { id: string; name: string } | null
  admins: { userId: string; name: string; email: string; addedAt: string }[]
  credentials: NoteCredentialRow[]
  createdAt: string
  updatedAt: string
}

export default function NoteDetailPage() {
  const params = useParams()
  const router = useRouter()
  const noteId = params.noteId as string

  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [note, setNote] = useState<NoteDetail | null>(null)
  const [historyFailed, setHistoryFailed] = useState(false)
  const [history, setHistory] = useState<AuditLogEntry[]>([])
  const [users, setUsers] = useState<OrganizationUser[]>([])
  const [teams, setTeams] = useState<TeamOption[]>([])

  const [isEditing, setIsEditing] = useState(false)
  const [addAdminDialogOpen, setAddAdminDialogOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isMutatingMember, setIsMutatingMember] = useState(false)

  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [candidates, setCandidates] = useState<PickerCandidate[]>([])
  const [candidatesLoading, setCandidatesLoading] = useState(false)
  const [hasMoreCandidates, setHasMoreCandidates] = useState(false)

  // 初回表示と更新後の再取得が並走しうるため、後から出したリクエストの結果だけを反映する
  // （応答が前後すると、追加・削除の前に取得した古い内容で表示が上書きされる）
  const noteRequestSeq = useRef(0)
  const fetchNote = useCallback(async () => {
    const seq = ++noteRequestSeq.current
    try {
      const res = await fetch(`/api/notes/${noteId}`)
      if (res.status === 404) {
        if (seq !== noteRequestSeq.current) return
        setNote(null)
        setLoadFailed(false)
        return
      }
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (seq !== noteRequestSeq.current) return
      setNote(data.note)
      setLoadFailed(false)
    } catch (err) {
      console.error(err)
      if (seq === noteRequestSeq.current) setLoadFailed(true)
    } finally {
      if (seq === noteRequestSeq.current) setLoading(false)
    }
  }, [noteId])

  const historyRequestSeq = useRef(0)
  const fetchHistory = useCallback(async () => {
    const seq = ++historyRequestSeq.current
    try {
      const res = await fetch(`/api/notes/${noteId}/history?limit=20`)
      if (!res.ok) throw new Error('Failed to fetch history')
      const data = await res.json()
      if (seq !== historyRequestSeq.current) return
      setHistory(data.logs)
      setHistoryFailed(false)
    } catch (err) {
      console.error(err)
      if (seq === historyRequestSeq.current) setHistoryFailed(true)
    }
  }, [noteId])

  useEffect(() => {
    fetchNote()
    fetchHistory()

    fetch('/api/users')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('failed'))))
      .then((data) => setUsers(data.items.map((u: { id: string; name: string; email: string }) => ({
        id: u.id,
        name: u.name,
        email: u.email,
      }))))
      .catch(console.error)

    fetch('/api/teams')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('failed'))))
      .then((data) => setTeams(data.items.map((t: { id: string; name: string }) => ({ id: t.id, name: t.name }))))
      .catch(console.error)
  }, [fetchNote, fetchHistory])

  const refresh = useCallback(async () => {
    await Promise.all([fetchNote(), fetchHistory()])
  }, [fetchNote, fetchHistory])

  async function patchNote(updates: Record<string, unknown>, errorMessage: string): Promise<boolean> {
    setIsSaving(true)
    try {
      const res = await mutateOrAlert(`/api/notes/${noteId}`, { method: 'PATCH', json: updates }, errorMessage)
      // 失敗時は編集 UI 側が入力を保持できるよう false を返す
      if (!res) return false
      await refresh()
      return true
    } finally {
      setIsSaving(false)
    }
  }

  async function handleSaveInfo(updates: NoteUpdate) {
    const ok = await patchNote(updates, 'ノートの更新に失敗しました')
    if (ok) setIsEditing(false)
  }

  async function handleSaveBody(body: string | null): Promise<boolean> {
    return patchNote({ body }, 'メモの更新に失敗しました')
  }

  async function handleToggleArchive() {
    if (!note) return
    const toArchived = note.status === 'active'
    if (toArchived && !confirm('このノートをアーカイブしますか?')) return
    await patchNote({ status: toArchived ? 'archived' : 'active' }, 'ステータスの変更に失敗しました')
  }

  async function handleDelete() {
    if (!note) return
    if (!confirm(
      `このノートを削除しますか?\n紐付いている Credential: ${note.credentials.length} 件\n` +
      (note.credentials.length > 0 ? '履歴を残したい場合はアーカイブを推奨します。' : '') +
      'この操作は取り消せません。',
    )) return

    setIsDeleting(true)
    const res = await mutateOrAlert(`/api/notes/${noteId}`, { method: 'DELETE' }, 'ノートの削除に失敗しました')
    if (!res) {
      setIsDeleting(false)
      return
    }
    router.push('/notes')
  }

  async function openAddDialog() {
    if (!note) return
    setAddDialogOpen(true)
    setCandidatesLoading(true)
    try {
      const res = await fetch('/api/inventory/credentials')
      if (!res.ok) throw new Error('Failed to fetch credentials')
      const data = await res.json()
      setHasMoreCandidates(data.hasMore === true)
      const memberIds = new Set(note.credentials.map((c) => c.id))
      setCandidates(data.items.map((c: {
        id: string
        name: string | null
        service: { id: string; name: string }
        keyType: { id: string; name: string }
        purpose: string | null
      }) => ({
        id: c.id,
        label: c.name ?? '名前未設定',
        sublabel: [`${c.service.name} / ${c.keyType.name}`, c.purpose].filter(Boolean).join(' / '),
        service: c.service,
        type: c.keyType,
        disabled: memberIds.has(c.id),
      })))
    } catch (err) {
      console.error(err)
      setCandidates([])
      setHasMoreCandidates(false)
    } finally {
      setCandidatesLoading(false)
    }
  }

  async function handleAddMembers(ids: string[]): Promise<boolean> {
    setIsMutatingMember(true)
    try {
      const res = await mutateOrAlert(
        `/api/notes/${noteId}/credentials`,
        { method: 'POST', json: { credentialIds: ids } },
        '追加に失敗しました',
      )
      if (!res) return false
      setAddDialogOpen(false)
      await refresh()
      return true
    } finally {
      setIsMutatingMember(false)
    }
  }

  async function handleRemoveMember(id: string) {
    if (!confirm('この Credential をノートから外しますか?')) return
    setIsMutatingMember(true)
    try {
      const res = await mutateOrAlert(`/api/notes/${noteId}/credentials/${id}`, { method: 'DELETE' }, '除外に失敗しました')
      if (!res) return
      await refresh()
    } finally {
      setIsMutatingMember(false)
    }
  }

  async function handleAddAdmin(userId: string) {
    setIsMutatingMember(true)
    try {
      const res = await mutateOrAlert(
        `/api/notes/${noteId}/admins`,
        { method: 'POST', json: { userId } },
        '管理者の追加に失敗しました',
      )
      if (!res) return
      setAddAdminDialogOpen(false)
      await refresh()
    } finally {
      setIsMutatingMember(false)
    }
  }

  async function handleRemoveAdmin(userId: string) {
    if (!confirm('このユーザーを管理者から外しますか?')) return
    setIsMutatingMember(true)
    try {
      const res = await mutateOrAlert(`/api/notes/${noteId}/admins/${userId}`, { method: 'DELETE' }, '管理者の削除に失敗しました')
      if (!res) return
      await refresh()
    } finally {
      setIsMutatingMember(false)
    }
  }

  if (loading) {
    return (
      <Page>
        <LoadingIndicator />
      </Page>
    )
  }

  if (loadFailed && !note) {
    return (
      <Page>
        <NotesBackLink />
        <LoadError
          onRetry={() => {
            setLoading(true)
            refresh()
          }}
        />
      </Page>
    )
  }

  if (!note) {
    return (
      <Page>
        <NotesBackLink />
        <p className="text-muted-foreground">ノートが見つかりませんでした。</p>
      </Page>
    )
  }

  // システムノートは、接続中インテグレーションの管理 Credential がメンバーにいる間は
  // アーカイブ・削除できない（spec-integration-credential-self-management.md §5.3）
  const hasManagedMembers =
    note.systemKey !== null && note.credentials.some((c) => c.managedIntegration)
  const managedLockMessage =
    'インテグレーション接続中は操作できません。切断は インテグレーション管理 から行えます'

  return (
    <Page>
      <NotesBackLink />

      <PageHeader
        title={note.title}
        badges={
          <>
            {note.status === 'archived' && <Badge>アーカイブ済み</Badge>}
            {note.systemKey !== null && <ManagedBadge />}
          </>
        }
        actions={
          <>
            {!isEditing && <Button onClick={() => setIsEditing(true)}>編集する</Button>}
            {note.status === 'active' ? (
              <Button
                onClick={handleToggleArchive}
                disabled={isSaving || hasManagedMembers}
                title={hasManagedMembers ? managedLockMessage : undefined}
              >
                アーカイブする
              </Button>
            ) : (
              <Button onClick={handleToggleArchive} disabled={isSaving}>
                復元する
              </Button>
            )}
            <Button
              variant="danger"
              onClick={handleDelete}
              disabled={hasManagedMembers}
              busy={isDeleting}
              busyLabel="削除中..."
              title={hasManagedMembers ? managedLockMessage : undefined}
            >
              削除する
            </Button>
          </>
        }
      />

      {loadFailed && (
        <ErrorBanner message="最新の内容を取得できませんでした。ページを読み込み直してください。" className="mb-4" />
      )}

      <div className="space-y-6">
        {isEditing ? (
          <NoteEditForm
            note={note}
            teams={teams}
            onSubmit={handleSaveInfo}
            onCancel={() => setIsEditing(false)}
            isSubmitting={isSaving}
          />
        ) : (
          <NoteInfoSection note={note} />
        )}

        <NoteBodySection body={note.body} onSave={handleSaveBody} isSaving={isSaving} />

        <NoteCredentialTable
          credentials={note.credentials}
          onAdd={openAddDialog}
          onRemove={handleRemoveMember}
          isRemoving={isMutatingMember}
          isSystemNote={note.systemKey !== null}
        />

        <AdminListSection
          admins={note.admins}
          onRemove={handleRemoveAdmin}
          onAddClick={() => setAddAdminDialogOpen(true)}
          isRemoving={isMutatingMember}
          requireOne
        />

        {historyFailed ? (
          <Section title="変更履歴">
            <LoadError className="py-6" onRetry={fetchHistory} />
          </Section>
        ) : (
          <AuditHistorySection logs={history} />
        )}
      </div>

      <AddAdminDialog
        open={addAdminDialogOpen}
        onClose={() => setAddAdminDialogOpen(false)}
        onSubmit={handleAddAdmin}
        isSubmitting={isMutatingMember}
        existingAdminIds={note.admins.map((a) => a.userId)}
        users={users}
      />

      <MultiSelectPickerDialog
        open={addDialogOpen}
        title="Credential を追加"
        searchPlaceholder="名前・用途で検索..."
        typeFilterLabel="キータイプ"
        disabledLabel="追加済み"
        submitLabel="追加する"
        submittingLabel="追加中..."
        candidates={candidates}
        loading={candidatesLoading}
        // この画面の検索は取得済みの候補だけが対象なので、残りは Credential 側から追加してもらう
        notice={
          hasMoreCandidates
            ? `新しい順に ${candidates.length.toLocaleString('ja-JP')} 件だけを候補にしています。ここにない Credential は、その詳細画面からノートに紐付けてください。`
            : null
        }
        onClose={() => setAddDialogOpen(false)}
        onSubmit={handleAddMembers}
        isSubmitting={isMutatingMember}
      />
    </Page>
  )
}

function NotesBackLink() {
  return <BackLink path="/notes">Notes に戻る</BackLink>
}
