'use client'

import { useEffect, useState, useCallback, useMemo } from 'react'
import Link from 'next/link'
import { NotebookText, Link as LinkIcon, Plus } from 'lucide-react'
import { MultiSelectPickerDialog, type PickerCandidate } from '@/components/multi-select-picker-dialog'
import {
  CreateNoteDialog,
  type CreateNoteInput,
  type NoteTemplateOption,
} from '../../notes/components/create-note-dialog'

export type RelatedNote = {
  id: string
  title: string
  status: string
}

export type NoteBadgeListProps = {
  notes: RelatedNote[]
}

/** 所属ノートのバッジ一覧（presentational） */
export function NoteBadgeList({ notes }: NoteBadgeListProps) {
  if (notes.length === 0) {
    return (
      <p className="text-sm text-gray-400">
        まだノートに紐付いていません。
      </p>
    )
  }

  return (
    <ul className="flex flex-wrap gap-2">
      {notes.map((note) => (
        <li key={note.id}>
          <Link
            href={`/notes/${note.id}`}
            className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-full border border-gray-200 text-gray-700 hover:bg-gray-50 hover:border-gray-300 transition-colors"
          >
            <NotebookText className="w-3.5 h-3.5 text-gray-400" />
            {note.title}
          </Link>
        </li>
      ))}
    </ul>
  )
}

export type RelatedNotesSectionProps = {
  credentialId: string
}

/** 所属ノートの表示と、既存ノートへの紐付け・新規作成を行うセクション（Credential 詳細用） */
export function RelatedNotesSection({ credentialId }: RelatedNotesSectionProps) {
  const [notes, setNotes] = useState<RelatedNote[]>([])
  const [attachDialogOpen, setAttachDialogOpen] = useState(false)
  const [candidateNotes, setCandidateNotes] = useState<{ id: string; label: string; sublabel: string | null }[]>([])
  const [candidatesLoading, setCandidatesLoading] = useState(false)
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [templates, setTemplates] = useState<NoteTemplateOption[]>([])
  const [isAttaching, setIsAttaching] = useState(false)
  const [isCreating, setIsCreating] = useState(false)

  const fetchNotes = useCallback(async () => {
    try {
      const params = new URLSearchParams({ status: 'active', credentialId })
      const res = await fetch(`/api/notes?${params.toString()}`)
      if (!res.ok) throw new Error('failed')
      const data = await res.json()
      setNotes(data.notes.map((n: RelatedNote) => ({
        id: n.id,
        title: n.title,
        status: n.status,
      })))
    } catch (err) {
      console.error(err)
    }
  }, [credentialId])

  useEffect(() => {
    fetchNotes()
  }, [fetchNotes])

  function openAttachDialog() {
    // 候補の取得はダイアログの onQueryChange（開いた直後に空文字で発火）が担う
    setCandidateNotes([])
    setCandidatesLoading(true)
    setAttachDialogOpen(true)
  }

  // ノート候補の検索。サーバー側の q 検索を使うことで、
  // 1 ページ（100 件）に収まらないノートも検索で到達できるようにする
  const searchNoteCandidates = useCallback(async (query: string) => {
    setCandidatesLoading(true)
    try {
      const params = new URLSearchParams({ status: 'active', perPage: '100' })
      if (query.trim()) params.set('q', query.trim())
      const res = await fetch(`/api/notes?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to fetch notes')
      const data = await res.json()
      setCandidateNotes(data.notes.map((n: { id: string; title: string; description: string | null }) => ({
        id: n.id,
        label: n.title,
        sublabel: n.description,
      })))
    } catch (err) {
      console.error(err)
      setCandidateNotes([])
    } finally {
      setCandidatesLoading(false)
    }
  }, [])

  // 紐付け済み判定は描画時に所属ノート（notes）から導出する。
  // 部分失敗後に fetchNotes() が走ると、成功した分が即座に「紐付け済み」表示へ反映される
  const attachedNoteIds = useMemo(() => new Set(notes.map((n) => n.id)), [notes])
  const candidates: PickerCandidate[] = useMemo(
    () => candidateNotes.map((n) => ({ ...n, disabled: attachedNoteIds.has(n.id) })),
    [candidateNotes, attachedNoteIds],
  )

  async function handleAttach(noteIds: string[]): Promise<boolean> {
    setIsAttaching(true)
    try {
      // ノートごとに個別 API のため逐次実行し、失敗したノートをまとめて通知する。
      // ネットワークエラーで途中の 1 件が throw しても残りの処理と表示更新を続ける
      const failed: string[] = []
      let succeeded = 0
      for (const noteId of noteIds) {
        try {
          const res = await fetch(`/api/notes/${noteId}/credentials`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ credentialIds: [credentialId] }),
          })
          if (!res.ok) throw new Error(`Failed to attach note (status ${res.status})`)
          succeeded++
        } catch (err) {
          console.error(err)
          failed.push(candidates.find((c) => c.id === noteId)?.label ?? noteId)
        }
      }
      // 1 件でも成功していればバッジ一覧（＝紐付け済み表示）を更新する
      if (succeeded > 0) await fetchNotes()
      if (failed.length > 0) {
        alert(`次のノートへの紐付けに失敗しました（権限がない場合、紐付けできるのはノート管理者のみです）: ${failed.join(', ')}`)
        return false
      }
      setAttachDialogOpen(false)
      return true
    } finally {
      setIsAttaching(false)
    }
  }

  async function openCreateDialog() {
    // テンプレート未取得のままダイアログを開くと「テンプレート未設定」と区別できないため、
    // 取得完了を待ってから開く。失敗時はその旨を通知した上でメモの手入力は可能にする
    try {
      const res = await fetch('/api/note-templates')
      if (!res.ok) throw new Error('Failed to fetch templates')
      const data = await res.json()
      setTemplates(data.templates)
    } catch (err) {
      console.error(err)
      setTemplates([])
      alert('テンプレートの取得に失敗しました。メモは手入力できます。')
    }
    setCreateDialogOpen(true)
  }

  async function handleCreate(data: CreateNoteInput): Promise<boolean> {
    setIsCreating(true)
    try {
      const res = await fetch('/api/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: data.title,
          description: data.description || undefined,
          category: data.category,
          body: data.body || undefined,
          credentialIds: [credentialId],
        }),
      })
      if (!res.ok) {
        const errBody = await res.json()
        throw new Error(typeof errBody.error === 'string' ? errBody.error : 'ノートの作成に失敗しました')
      }
      setCreateDialogOpen(false)
      await fetchNotes()
      return true
    } catch (err) {
      // 失敗時は Dialog 側が入力を保持できるよう false を返す
      console.error(err)
      alert(err instanceof Error ? err.message : 'ノートの作成に失敗しました')
      return false
    } finally {
      setIsCreating(false)
    }
  }

  return (
    <section className="border rounded-lg p-5 bg-white">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-gray-900">所属ノート</h3>
        <div className="flex items-center gap-2">
          <button
            onClick={openAttachDialog}
            className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            <LinkIcon className="w-3 h-3" />
            紐付け
          </button>
          <button
            onClick={openCreateDialog}
            className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            <Plus className="w-3 h-3" />
            新規作成
          </button>
        </div>
      </div>
      <NoteBadgeList notes={notes} />

      <MultiSelectPickerDialog
        open={attachDialogOpen}
        title="ノートに紐付け"
        searchPlaceholder="ノートを検索..."
        disabledLabel="紐付け済み"
        submitLabel="紐付ける"
        submittingLabel="紐付け中..."
        candidates={candidates}
        loading={candidatesLoading}
        onClose={() => setAttachDialogOpen(false)}
        onSubmit={handleAttach}
        isSubmitting={isAttaching}
        onQueryChange={searchNoteCandidates}
      />

      <CreateNoteDialog
        open={createDialogOpen}
        templates={templates}
        onClose={() => setCreateDialogOpen(false)}
        onSubmit={handleCreate}
        isSubmitting={isCreating}
        footnote="この Credential が紐付いた状態でノートが作成されます。"
      />
    </section>
  )
}
