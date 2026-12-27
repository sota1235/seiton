'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, Plus, Search, SlidersHorizontal } from 'lucide-react'
import { usePermission } from '@/components/auth/permission-provider'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { mutateOrAlert } from '@/lib/api-error'
import { NOTE_CATEGORY_OPTIONS } from '@/lib/constants'
import { NoteList } from './components/note-list'
import { CreateNoteDialog } from './components/create-note-dialog'
import { NoteTemplateManagerDialog } from './components/note-template-manager-dialog'
import type { CreateNoteInput, NoteTemplateOption } from './components/create-note-dialog'
import type { NoteListItem } from './components/note-card'

const PER_PAGE = 50

export default function NotesPage() {
  const router = useRouter()
  const { can } = usePermission()
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [notes, setNotes] = useState<NoteListItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [templates, setTemplates] = useState<NoteTemplateOption[]>([])
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'active' | 'archived' | 'all'>('active')
  const [category, setCategory] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // 条件を変えるたびに取得するため、後から出したリクエストの結果だけを反映する
  const notesRequestSeq = useRef(0)
  const fetchNotes = useCallback(async () => {
    const seq = ++notesRequestSeq.current
    setLoading(true)
    setLoadFailed(false)
    try {
      const params = new URLSearchParams()
      if (query) params.set('q', query)
      params.set('status', status)
      if (category) params.set('category', category)
      params.set('page', String(page))
      params.set('perPage', String(PER_PAGE))
      const res = await fetch(`/api/notes?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (seq !== notesRequestSeq.current) return
      setNotes(data.notes)
      setTotal(data.total)
    } catch (err) {
      console.error(err)
      if (seq === notesRequestSeq.current) setLoadFailed(true)
    } finally {
      if (seq === notesRequestSeq.current) setLoading(false)
    }
  }, [query, status, category, page])

  const fetchTemplates = useCallback(async () => {
    try {
      const res = await fetch('/api/note-templates')
      if (!res.ok) throw new Error('Failed to fetch templates')
      const data = await res.json()
      setTemplates(data.templates)
    } catch (err) {
      console.error(err)
    }
  }, [])

  useEffect(() => {
    // 入力中の連続フェッチを避けるため、検索キーワードはデバウンスする
    const timer = setTimeout(fetchNotes, query ? 300 : 0)
    return () => clearTimeout(timer)
  }, [fetchNotes, query])

  // フィルタ・検索条件が変わったら 1 ページ目に戻す
  useEffect(() => {
    setPage(1)
  }, [query, status, category])

  useEffect(() => {
    fetchTemplates()
  }, [fetchTemplates])

  async function handleCreate(data: CreateNoteInput): Promise<boolean> {
    setIsSubmitting(true)
    try {
      const res = await mutateOrAlert(
        '/api/notes',
        {
          method: 'POST',
          json: {
            title: data.title,
            description: data.description || undefined,
            category: data.category,
            body: data.body || undefined,
          },
        },
        'ノートの作成に失敗しました',
      )
      // 失敗時は Dialog 側が入力を保持できるよう false を返す
      if (!res) return false
      const { note } = await res.json()
      setDialogOpen(false)
      router.push(`/notes/${note.id}`)
      return true
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleCreateTemplate(data: { name: string; body: string }): Promise<boolean> {
    setIsSubmitting(true)
    try {
      const res = await mutateOrAlert('/api/note-templates', { method: 'POST', json: data }, 'テンプレートの作成に失敗しました')
      if (!res) return false
      await fetchTemplates()
      return true
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleUpdateTemplate(templateId: string, data: { name: string; body: string }): Promise<boolean> {
    setIsSubmitting(true)
    try {
      const res = await mutateOrAlert(
        `/api/note-templates/${templateId}`,
        { method: 'PATCH', json: data },
        'テンプレートの更新に失敗しました',
      )
      if (!res) return false
      await fetchTemplates()
      return true
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleDeleteTemplate(templateId: string) {
    setIsSubmitting(true)
    try {
      const res = await mutateOrAlert(`/api/note-templates/${templateId}`, { method: 'DELETE' }, 'テンプレートの削除に失敗しました')
      if (!res) return
      await fetchTemplates()
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="p-4 sm:p-8 max-w-4xl">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold">Notes</h2>
          <p className="text-sm text-muted-foreground mt-1">
            複数の Credential を意味のある単位で束ねて管理
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can('note', 'manage_templates') && (
            <button
              onClick={() => setTemplateDialogOpen(true)}
              className="flex items-center gap-1.5 text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4" />
              テンプレート管理
            </button>
          )}
          <button
            onClick={() => setDialogOpen(true)}
            className="flex items-center gap-1.5 text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            ノートを作成
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 mb-4">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="タイトル・説明・メモを検索"
            className="w-full text-sm border rounded-md pl-9 pr-3 py-1.5 bg-white text-gray-700"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as typeof status)}
          className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
        >
          <option value="active">Active</option>
          <option value="archived">アーカイブ済み</option>
          <option value="all">すべて</option>
        </select>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
        >
          <option value="">全カテゴリ</option>
          {NOTE_CATEGORY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingIndicator />
      ) : loadFailed ? (
        <LoadError onRetry={fetchNotes} />
      ) : (
        <>
          <NoteList notes={notes} />
          {total > PER_PAGE && (
            <div className="flex items-center justify-between mt-4 text-sm text-gray-600">
              <span>
                全 {total} 件中 {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, total)} 件
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="flex items-center gap-1 px-3 py-1.5 rounded border border-gray-200 hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  <ChevronLeft className="w-4 h-4" />
                  前へ
                </button>
                <button
                  onClick={() => setPage((p) => p + 1)}
                  disabled={page * PER_PAGE >= total}
                  className="flex items-center gap-1 px-3 py-1.5 rounded border border-gray-200 hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  次へ
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <CreateNoteDialog
        open={dialogOpen}
        templates={templates}
        onClose={() => setDialogOpen(false)}
        onSubmit={handleCreate}
        isSubmitting={isSubmitting}
      />

      <NoteTemplateManagerDialog
        open={templateDialogOpen}
        templates={templates}
        onClose={() => setTemplateDialogOpen(false)}
        onCreate={handleCreateTemplate}
        onUpdate={handleUpdateTemplate}
        onDelete={handleDeleteTemplate}
        isSubmitting={isSubmitting}
      />
    </div>
  )
}
