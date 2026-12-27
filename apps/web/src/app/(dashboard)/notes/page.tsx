'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { usePermission } from '@/components/auth/permission-provider'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Button } from '@/components/ui/button'
import { SearchInput, Select } from '@/components/ui/field'
import { Page, PageHeader } from '@/components/ui/page'
import { Pagination } from '@/components/ui/pagination'
import { useListView } from '@/hooks/use-list-view'
import { mutateOrAlert } from '@/lib/api-error'
import { NOTE_CATEGORY_OPTIONS } from '@/lib/constants'
import { NoteList } from './components/note-list'
import { CreateNoteDialog } from './components/create-note-dialog'
import { NoteTemplateManagerDialog } from './components/note-template-manager-dialog'
import type { CreateNoteInput, NoteTemplateOption } from './components/create-note-dialog'
import type { NoteListItem } from './components/note-list'
import { parseNotesView, toNotesQuery } from './notes-view'

const PER_PAGE = 50

export default function NotesPage() {
  const router = useRouter()
  const [view, updateView] = useListView({ path: '/notes', parse: parseNotesView, toQuery: toNotesQuery })
  const { search, status, category, page } = view
  const { can } = usePermission()
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [notes, setNotes] = useState<NoteListItem[]>([])
  const [total, setTotal] = useState(0)
  const [templates, setTemplates] = useState<NoteTemplateOption[]>([])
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
      if (search) params.set('q', search)
      params.set('status', status || 'active')
      if (category) params.set('category', category)
      params.set('page', String(page))
      params.set('perPage', String(PER_PAGE))
      const res = await fetch(`/api/notes?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (seq !== notesRequestSeq.current) return
      // アーカイブなどで件数が減り、開いていたページがなくなったら、最後のページを開く
      const lastPage = Math.max(1, Math.ceil(data.total / PER_PAGE))
      if (page > lastPage) {
        updateView({ page: lastPage })
        return
      }
      setNotes(data.notes)
      setTotal(data.total)
    } catch (err) {
      console.error(err)
      if (seq === notesRequestSeq.current) setLoadFailed(true)
    } finally {
      if (seq === notesRequestSeq.current) setLoading(false)
    }
  }, [search, status, category, page, updateView])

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
    const timer = setTimeout(fetchNotes, search ? 300 : 0)
    return () => clearTimeout(timer)
  }, [fetchNotes, search])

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
    <Page>
      <PageHeader
        title="Notes"
        actions={
          <>
            {can('note', 'manage_templates') && (
              <Button onClick={() => setTemplateDialogOpen(true)}>テンプレートを管理</Button>
            )}
            <Button variant="primary" icon={<Plus />} onClick={() => setDialogOpen(true)}>
              ノートを作成
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput
          value={search}
          onChange={(e) => updateView({ search: e.target.value, page: 1 })}
          maxLength={200}
          placeholder="タイトル・説明・メモを検索..."
          aria-label="ノートを検索"
          className="w-full sm:w-72"
        />
        <Select
          aria-label="カテゴリ"
          value={category}
          onChange={(e) => updateView({ category: e.target.value, page: 1 })}
          className="w-auto"
        >
          <option value="">すべてのカテゴリ</option>
          {NOTE_CATEGORY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </Select>
        <Select
          aria-label="ステータス"
          value={status}
          onChange={(e) => updateView({ status: e.target.value, page: 1 })}
          className="w-auto"
        >
          <option value="">アーカイブを除く</option>
          <option value="archived">アーカイブのみ</option>
          <option value="all">すべて</option>
        </Select>
      </div>

      {loading ? (
        <LoadingIndicator />
      ) : loadFailed ? (
        <LoadError onRetry={fetchNotes} />
      ) : (
        <>
          <NoteList notes={notes} isFiltered={search !== '' || category !== '' || status === 'archived'} />
          <Pagination
            page={page}
            totalPages={Math.ceil(total / PER_PAGE)}
            totalCount={total}
            onChange={(next) => updateView({ page: next })}
          />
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
    </Page>
  )
}
