'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { Archive, ArchiveRestore, ArrowLeft, Loader2, NotebookText, Pencil, Trash2 } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { NoteMetadataPanel } from './components/note-metadata-panel'
import { NoteBodySection } from './components/note-body-section'
import { NoteCredentialTable } from './components/note-credential-table'
import { ManagedBadge } from '@/components/managed-badge'
import { MultiSelectPickerDialog } from '@/components/multi-select-picker-dialog'
import { NoteAdminSection } from './components/note-admin-section'
import type { NoteMetadataUpdate, TeamOption } from './components/note-metadata-panel'
import type { NoteCredentialRow } from './components/note-credential-table'
import type { PickerCandidate } from '@/components/multi-select-picker-dialog'
import type { AdminCandidate } from './components/note-admin-section'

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

type HistoryLog = {
  id: string
  action: string
  actorId: string | null
  before: unknown
  after: unknown
  createdAt: string
}

const ACTION_LABELS: Record<string, string> = {
  'note.create': 'ノートを作成',
  'note.update': 'メタデータを更新',
  'note_credential.add': 'Credential を追加',
  'note_credential.remove': 'Credential を除外',
  'note_admin.add': '管理者を追加',
  'note_admin.remove': '管理者を削除',
}

export default function NoteDetailPage() {
  const params = useParams()
  const router = useRouter()
  const noteId = params.noteId as string

  const [loading, setLoading] = useState(true)
  const [note, setNote] = useState<NoteDetail | null>(null)
  const [history, setHistory] = useState<HistoryLog[]>([])
  const [users, setUsers] = useState<AdminCandidate[]>([])
  const [teams, setTeams] = useState<TeamOption[]>([])

  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isMutatingMember, setIsMutatingMember] = useState(false)

  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [candidates, setCandidates] = useState<PickerCandidate[]>([])
  const [candidatesLoading, setCandidatesLoading] = useState(false)

  // 初回表示と更新後の再取得が並走しうるため、後から出したリクエストの結果だけを反映する
  // （応答が前後すると、追加・削除の前に取得した古い内容で表示が上書きされる）
  const noteRequestSeq = useRef(0)
  const fetchNote = useCallback(async () => {
    const seq = ++noteRequestSeq.current
    try {
      const res = await fetch(`/api/notes/${noteId}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (seq !== noteRequestSeq.current) return
      setNote(data.note)
    } catch (err) {
      console.error(err)
      if (seq === noteRequestSeq.current) setNote(null)
    } finally {
      if (seq === noteRequestSeq.current) setLoading(false)
    }
  }, [noteId])

  const historyRequestSeq = useRef(0)
  const fetchHistory = useCallback(async () => {
    const seq = ++historyRequestSeq.current
    try {
      const res = await fetch(`/api/notes/${noteId}/history?limit=20`)
      if (!res.ok) return
      const data = await res.json()
      if (seq !== historyRequestSeq.current) return
      setHistory(data.logs)
    } catch (err) {
      console.error(err)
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
      const res = await fetch(`/api/notes/${noteId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
      if (!res.ok) {
        const errBody = await res.json()
        throw new Error(typeof errBody.error === 'string' ? errBody.error : errorMessage)
      }
      await refresh()
      return true
    } catch (err) {
      // 失敗時は編集 UI 側が入力を保持できるよう false を返す
      console.error(err)
      alert(err instanceof Error ? err.message : errorMessage)
      return false
    } finally {
      setIsSaving(false)
    }
  }

  async function handleSaveTitle() {
    const ok = await patchNote(
      { title: editTitle, description: editDescription || null },
      'ノートの更新に失敗しました',
    )
    if (ok) setIsEditingTitle(false)
  }

  async function handleSaveMetadata(updates: NoteMetadataUpdate): Promise<boolean> {
    return patchNote(updates, 'メタデータの更新に失敗しました')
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
    try {
      const res = await fetch(`/api/notes/${noteId}`, { method: 'DELETE' })
      if (!res.ok) {
        const errBody = await res.json()
        throw new Error(typeof errBody.error === 'string' ? errBody.error : 'ノートの削除に失敗しました')
      }
      router.push('/notes')
    } catch (err) {
      console.error(err)
      alert(err instanceof Error ? err.message : 'ノートの削除に失敗しました')
      setIsDeleting(false)
    }
  }

  async function openAddDialog() {
    if (!note) return
    setAddDialogOpen(true)
    setCandidatesLoading(true)
    try {
      const res = await fetch('/api/inventory/credentials')
      if (!res.ok) throw new Error('Failed to fetch credentials')
      const data = await res.json()
      const memberIds = new Set(note.credentials.map((c) => c.id))
      setCandidates(data.items.map((c: {
        id: string
        service: { name: string }
        keyType: { name: string }
        purpose: string | null
      }) => ({
        id: c.id,
        label: `${c.service.name} / ${c.keyType.name}`,
        sublabel: c.purpose,
        disabled: memberIds.has(c.id),
      })))
    } catch (err) {
      console.error(err)
      setCandidates([])
    } finally {
      setCandidatesLoading(false)
    }
  }

  async function handleAddMembers(ids: string[]): Promise<boolean> {
    setIsMutatingMember(true)
    try {
      const res = await fetch(`/api/notes/${noteId}/credentials`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credentialIds: ids }),
      })
      if (!res.ok) {
        const errBody = await res.json()
        throw new Error(typeof errBody.error === 'string' ? errBody.error : '追加に失敗しました')
      }
      setAddDialogOpen(false)
      await refresh()
      return true
    } catch (err) {
      console.error(err)
      alert(err instanceof Error ? err.message : '追加に失敗しました')
      return false
    } finally {
      setIsMutatingMember(false)
    }
  }

  async function handleRemoveMember(id: string) {
    if (!confirm('この Credential をノートから外しますか?')) return
    setIsMutatingMember(true)
    try {
      const res = await fetch(`/api/notes/${noteId}/credentials/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const errBody = await res.json()
        throw new Error(typeof errBody.error === 'string' ? errBody.error : '除外に失敗しました')
      }
      await refresh()
    } catch (err) {
      console.error(err)
      alert(err instanceof Error ? err.message : '除外に失敗しました')
    } finally {
      setIsMutatingMember(false)
    }
  }

  async function handleAddAdmin(userId: string): Promise<boolean> {
    setIsMutatingMember(true)
    try {
      const res = await fetch(`/api/notes/${noteId}/admins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      })
      if (!res.ok) {
        const errBody = await res.json()
        throw new Error(typeof errBody.error === 'string' ? errBody.error : '管理者の追加に失敗しました')
      }
      await refresh()
      return true
    } catch (err) {
      console.error(err)
      alert(err instanceof Error ? err.message : '管理者の追加に失敗しました')
      return false
    } finally {
      setIsMutatingMember(false)
    }
  }

  async function handleRemoveAdmin(userId: string) {
    if (!confirm('このユーザーを管理者から外しますか?')) return
    setIsMutatingMember(true)
    try {
      const res = await fetch(`/api/notes/${noteId}/admins/${userId}`, { method: 'DELETE' })
      if (!res.ok) {
        const errBody = await res.json()
        throw new Error(typeof errBody.error === 'string' ? errBody.error : '管理者の削除に失敗しました')
      }
      await refresh()
    } catch (err) {
      console.error(err)
      alert(err instanceof Error ? err.message : '管理者の削除に失敗しました')
    } finally {
      setIsMutatingMember(false)
    }
  }

  if (loading) {
    return (
      <div className="p-4 sm:p-8 max-w-4xl">
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" />
          <span>読み込み中...</span>
        </div>
      </div>
    )
  }

  if (!note) {
    return (
      <div className="p-4 sm:p-8 max-w-4xl">
        <p className="text-muted-foreground">ノートが見つかりませんでした。</p>
        <Link href="/notes" className="text-sm text-blue-600 hover:underline mt-2 inline-block">
          ノート一覧に戻る
        </Link>
      </div>
    )
  }

  // システムノートは、接続中インテグレーションの管理 Credential がメンバーにいる間は
  // アーカイブ・削除できない（spec-integration-credential-self-management.md §5.3）
  const hasManagedMembers =
    note.systemKey !== null && note.credentials.some((c) => c.managedIntegration)
  const managedLockMessage =
    'インテグレーション接続中は操作できません。切断は インテグレーション管理 から行えます'

  return (
    <div className="p-4 sm:p-8 max-w-4xl space-y-4">
      <div>
        <Link
          href="/notes"
          className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors mb-4"
        >
          <ArrowLeft className="w-4 h-4" />
          ノート一覧
        </Link>

        {isEditingTitle ? (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">タイトル</label>
              <input
                type="text"
                maxLength={200}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full max-w-md text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">説明</label>
              <textarea
                maxLength={500}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                className="w-full max-w-md text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 resize-none"
                rows={2}
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleSaveTitle}
                disabled={isSaving || !editTitle.trim()}
                className="text-sm px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
              >
                {isSaving ? '保存中...' : '保存'}
              </button>
              <button
                onClick={() => setIsEditingTitle(false)}
                className="text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
              >
                キャンセル
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <NotebookText className="w-5 h-5 text-gray-400 shrink-0" />
                <h2 className="text-2xl font-bold truncate">{note.title}</h2>
                {note.status === 'archived' && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 shrink-0">
                    アーカイブ済み
                  </span>
                )}
                {note.systemKey !== null && <ManagedBadge />}
              </div>
              {note.description && (
                <p className="text-sm text-muted-foreground mt-1">{note.description}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  setEditTitle(note.title)
                  setEditDescription(note.description ?? '')
                  setIsEditingTitle(true)
                }}
                className="flex items-center gap-1 text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
                編集
              </button>
              <button
                onClick={handleToggleArchive}
                disabled={isSaving || (note.status === 'active' && hasManagedMembers)}
                title={
                  note.status === 'active' && hasManagedMembers
                    ? managedLockMessage
                    : undefined
                }
                className="flex items-center gap-1 text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {note.status === 'active' ? (
                  <><Archive className="w-3.5 h-3.5" />アーカイブ</>
                ) : (
                  <><ArchiveRestore className="w-3.5 h-3.5" />アーカイブ解除</>
                )}
              </button>
              <button
                onClick={handleDelete}
                disabled={isDeleting || hasManagedMembers}
                title={hasManagedMembers ? managedLockMessage : undefined}
                className="flex items-center gap-1 text-sm px-3 py-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {isDeleting ? '削除中...' : '削除'}
              </button>
            </div>
          </div>
        )}
      </div>

      <NoteMetadataPanel
        metadata={{
          category: note.category,
          ownerTeam: note.ownerTeam,
        }}
        teams={teams}
        onSave={handleSaveMetadata}
        isSaving={isSaving}
      />

      <NoteBodySection body={note.body} onSave={handleSaveBody} isSaving={isSaving} />

      <NoteCredentialTable
        credentials={note.credentials}
        onAdd={openAddDialog}
        onRemove={handleRemoveMember}
        isRemoving={isMutatingMember}
        isSystemNote={note.systemKey !== null}
      />

      <NoteAdminSection
        admins={note.admins.map((a) => ({ userId: a.userId, name: a.name, email: a.email }))}
        candidates={users}
        onAdd={handleAddAdmin}
        onRemove={handleRemoveAdmin}
        isSubmitting={isMutatingMember}
      />

      <div className="border rounded-lg p-4 bg-white">
        <h3 className="text-sm font-semibold text-gray-900 mb-3">履歴</h3>
        {history.length === 0 ? (
          <p className="text-sm text-gray-400">履歴はまだありません。</p>
        ) : (
          <ul className="space-y-2">
            {history.map((log) => (
              <li key={log.id} className="flex items-center gap-3 text-sm">
                <span className="text-xs text-gray-400 shrink-0 w-36">{formatDate(log.createdAt)}</span>
                <span className="text-gray-700">{ACTION_LABELS[log.action] ?? log.action}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <MultiSelectPickerDialog
        open={addDialogOpen}
        title="Credential を追加"
        searchPlaceholder="検索..."
        disabledLabel="追加済み"
        submitLabel="追加する"
        submittingLabel="追加中..."
        candidates={candidates}
        loading={candidatesLoading}
        onClose={() => setAddDialogOpen(false)}
        onSubmit={handleAddMembers}
        isSubmitting={isMutatingMember}
      />
    </div>
  )
}
