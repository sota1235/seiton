'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { Archive, ArchiveRestore, ArrowLeft, Loader2, NotebookText, Pencil, Trash2 } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { SensitivityBadge } from '../components/note-card'
import { NoteMetadataPanel } from './components/note-metadata-panel'
import { NoteBodySection } from './components/note-body-section'
import { NoteMemberSection } from './components/note-member-section'
import { AddNoteMemberDialog } from './components/add-note-member-dialog'
import { NoteAdminSection } from './components/note-admin-section'
import type { NoteMetadataUpdate, TeamOption } from './components/note-metadata-panel'
import type { NoteMemberItem } from './components/note-member-section'
import type { MemberCandidate } from './components/add-note-member-dialog'
import type { AdminCandidate } from './components/note-admin-section'

type NoteDetail = {
  id: string
  title: string
  description: string | null
  body: string | null
  category: string
  status: string
  sensitivityLevel: string | null
  ownerTeam: { id: string; name: string } | null
  rotationPeriodDays: number | null
  referenceUrl: string | null
  admins: { userId: string; name: string; email: string; addedAt: string }[]
  credentials: {
    id: string
    serviceName: string | null
    keyTypeName: string | null
    identifierHint: string | null
    sensitivityLevel: string | null
    status: string
    addedAt: string
  }[]
  locations: {
    id: string
    integrationType: string
    locationType: string
    identifier: string
    path: string
    deletedAt: string | null
    addedAt: string
  }[]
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
  'note_location.add': 'Location を追加',
  'note_location.remove': 'Location を除外',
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

  const [addDialogKind, setAddDialogKind] = useState<'credential' | 'location' | null>(null)
  const [candidates, setCandidates] = useState<MemberCandidate[]>([])
  const [candidatesLoading, setCandidatesLoading] = useState(false)

  const fetchNote = useCallback(async () => {
    try {
      const res = await fetch(`/api/notes/${noteId}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setNote(data.note)
    } catch (err) {
      console.error(err)
      setNote(null)
    } finally {
      setLoading(false)
    }
  }, [noteId])

  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch(`/api/notes/${noteId}/history?limit=20`)
      if (!res.ok) return
      const data = await res.json()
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

  async function patchNote(updates: Record<string, unknown>, errorMessage: string) {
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
    } catch (err) {
      console.error(err)
      alert(err instanceof Error ? err.message : errorMessage)
    } finally {
      setIsSaving(false)
    }
  }

  async function handleSaveTitle() {
    await patchNote(
      { title: editTitle, description: editDescription || null },
      'ノートの更新に失敗しました',
    )
    setIsEditingTitle(false)
  }

  async function handleSaveMetadata(updates: NoteMetadataUpdate) {
    await patchNote(updates, 'メタデータの更新に失敗しました')
  }

  async function handleSaveBody(body: string | null) {
    await patchNote({ body }, 'メモの更新に失敗しました')
  }

  async function handleToggleArchive() {
    if (!note) return
    const toArchived = note.status === 'active'
    if (toArchived && !confirm('このノートをアーカイブしますか? 実効値の解決対象から外れます。')) return
    await patchNote({ status: toArchived ? 'archived' : 'active' }, 'ステータスの変更に失敗しました')
  }

  async function handleDelete() {
    if (!note) return
    const memberCount = note.credentials.length + note.locations.length
    if (!confirm(
      `このノートを削除しますか?\n紐付いているメンバー: Credential ${note.credentials.length} 件 / Location ${note.locations.length} 件\n` +
      (memberCount > 0 ? '履歴を残したい場合はアーカイブを推奨します。' : '') +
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

  async function openAddDialog(kind: 'credential' | 'location') {
    if (!note) return
    setAddDialogKind(kind)
    setCandidatesLoading(true)
    try {
      if (kind === 'credential') {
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
          alreadyMember: memberIds.has(c.id),
        })))
      } else {
        const res = await fetch('/api/inventory/locations')
        if (!res.ok) throw new Error('Failed to fetch locations')
        const data = await res.json()
        const memberIds = new Set(note.locations.map((l) => l.id))
        setCandidates(data.items.map((l: {
          id: string
          identifier: string
          integrationType: string
          path: string
        }) => ({
          id: l.id,
          label: l.identifier,
          sublabel: `${l.integrationType} / ${l.path}`,
          alreadyMember: memberIds.has(l.id),
        })))
      }
    } catch (err) {
      console.error(err)
      setCandidates([])
    } finally {
      setCandidatesLoading(false)
    }
  }

  async function handleAddMembers(ids: string[]) {
    if (!addDialogKind) return
    setIsMutatingMember(true)
    try {
      const path = addDialogKind === 'credential' ? 'credentials' : 'locations'
      const body = addDialogKind === 'credential' ? { credentialIds: ids } : { locationIds: ids }
      const res = await fetch(`/api/notes/${noteId}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const errBody = await res.json()
        throw new Error(typeof errBody.error === 'string' ? errBody.error : '追加に失敗しました')
      }
      setAddDialogKind(null)
      await refresh()
    } catch (err) {
      console.error(err)
      alert(err instanceof Error ? err.message : '追加に失敗しました')
    } finally {
      setIsMutatingMember(false)
    }
  }

  async function handleRemoveMember(kind: 'credential' | 'location', id: string) {
    if (!confirm('このメンバーをノートから外しますか?')) return
    setIsMutatingMember(true)
    try {
      const path = kind === 'credential' ? 'credentials' : 'locations'
      const res = await fetch(`/api/notes/${noteId}/${path}/${id}`, { method: 'DELETE' })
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

  async function handleAddAdmin(userId: string) {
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
    } catch (err) {
      console.error(err)
      alert(err instanceof Error ? err.message : '管理者の追加に失敗しました')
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
      <div className="p-8 max-w-4xl">
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" />
          <span>読み込み中...</span>
        </div>
      </div>
    )
  }

  if (!note) {
    return (
      <div className="p-8 max-w-4xl">
        <p className="text-muted-foreground">ノートが見つかりませんでした。</p>
        <Link href="/notes" className="text-sm text-blue-600 hover:underline mt-2 inline-block">
          ノート一覧に戻る
        </Link>
      </div>
    )
  }

  const credentialItems: NoteMemberItem[] = note.credentials.map((c) => ({
    id: c.id,
    label: [c.serviceName, c.keyTypeName].filter(Boolean).join(' / ') || c.id,
    sublabel: c.identifierHint ? `••••${c.identifierHint}` : null,
    href: `/inventory/credentials/${c.id}`,
  }))

  const locationItems: NoteMemberItem[] = note.locations.map((l) => ({
    id: l.id,
    label: l.identifier,
    sublabel: `${l.integrationType} / ${l.path}`,
    href: `/inventory/${l.id}`,
    deleted: l.deletedAt !== null,
  }))

  return (
    <div className="p-8 max-w-4xl space-y-4">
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
          <div className="flex items-start justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <NotebookText className="w-5 h-5 text-gray-400 shrink-0" />
                <h2 className="text-2xl font-bold truncate">{note.title}</h2>
                <SensitivityBadge level={note.sensitivityLevel} />
                {note.status === 'archived' && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 shrink-0">
                    アーカイブ済み
                  </span>
                )}
              </div>
              {note.description && (
                <p className="text-sm text-muted-foreground mt-1">{note.description}</p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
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
                disabled={isSaving}
                className="flex items-center gap-1 text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50"
              >
                {note.status === 'active' ? (
                  <><Archive className="w-3.5 h-3.5" />アーカイブ</>
                ) : (
                  <><ArchiveRestore className="w-3.5 h-3.5" />アーカイブ解除</>
                )}
              </button>
              <button
                onClick={handleDelete}
                disabled={isDeleting}
                className="flex items-center gap-1 text-sm px-3 py-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {isDeleting ? '削除中...' : '削除'}
              </button>
            </div>
          </div>
        )}
      </div>

      <NoteMetadataPanel
        key={note.updatedAt}
        metadata={{
          category: note.category,
          sensitivityLevel: note.sensitivityLevel,
          ownerTeam: note.ownerTeam,
          rotationPeriodDays: note.rotationPeriodDays,
          referenceUrl: note.referenceUrl,
        }}
        teams={teams}
        onSave={handleSaveMetadata}
        isSaving={isSaving}
      />

      <NoteBodySection body={note.body} onSave={handleSaveBody} isSaving={isSaving} />

      <NoteAdminSection
        admins={note.admins.map((a) => ({ userId: a.userId, name: a.name, email: a.email }))}
        candidates={users}
        onAdd={handleAddAdmin}
        onRemove={handleRemoveAdmin}
        isSubmitting={isMutatingMember}
      />

      <NoteMemberSection
        kind="credential"
        items={credentialItems}
        onAdd={() => openAddDialog('credential')}
        onRemove={(id) => handleRemoveMember('credential', id)}
        isRemoving={isMutatingMember}
      />

      <NoteMemberSection
        kind="location"
        items={locationItems}
        onAdd={() => openAddDialog('location')}
        onRemove={(id) => handleRemoveMember('location', id)}
        isRemoving={isMutatingMember}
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

      <AddNoteMemberDialog
        open={addDialogKind !== null}
        kind={addDialogKind ?? 'credential'}
        candidates={candidates}
        loading={candidatesLoading}
        onClose={() => setAddDialogKind(null)}
        onSubmit={handleAddMembers}
        isSubmitting={isMutatingMember}
      />
    </div>
  )
}
