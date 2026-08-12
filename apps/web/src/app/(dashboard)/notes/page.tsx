'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Plus, Search } from 'lucide-react'
import { NoteList } from './components/note-list'
import { CreateNoteDialog, NOTE_CATEGORY_OPTIONS } from './components/create-note-dialog'
import type { CreateNoteInput } from './components/create-note-dialog'
import type { NoteListItem } from './components/note-card'

export default function NotesPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [notes, setNotes] = useState<NoteListItem[]>([])
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'active' | 'archived' | 'all'>('active')
  const [category, setCategory] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const fetchNotes = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (query) params.set('q', query)
      params.set('status', status)
      if (category) params.set('category', category)
      const res = await fetch(`/api/notes?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setNotes(data.notes)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [query, status, category])

  useEffect(() => {
    // 入力中の連続フェッチを避けるため、検索キーワードはデバウンスする
    const timer = setTimeout(fetchNotes, query ? 300 : 0)
    return () => clearTimeout(timer)
  }, [fetchNotes, query])

  async function handleCreate(data: CreateNoteInput) {
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: data.title,
          description: data.description || undefined,
          category: data.category,
        }),
      })
      if (!res.ok) {
        const errBody = await res.json()
        throw new Error(typeof errBody.error === 'string' ? errBody.error : 'ノートの作成に失敗しました')
      }
      const { note } = await res.json()
      setDialogOpen(false)
      router.push(`/notes/${note.id}`)
    } catch (err) {
      console.error(err)
      alert(err instanceof Error ? err.message : 'ノートの作成に失敗しました')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="p-8 max-w-4xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold">Notes</h2>
          <p className="text-sm text-muted-foreground mt-1">
            複数の Credential / Location を意味のある単位で束ねて管理
          </p>
        </div>
        <button
          onClick={() => setDialogOpen(true)}
          className="flex items-center gap-1.5 text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
        >
          <Plus className="w-4 h-4" />
          ノートを作成
        </button>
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
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" />
          <span>読み込み中...</span>
        </div>
      ) : (
        <NoteList notes={notes} />
      )}

      <CreateNoteDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSubmit={handleCreate}
        isSubmitting={isSubmitting}
      />
    </div>
  )
}
