'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { NotebookText } from 'lucide-react'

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
        まだノートに紐付いていません。ノート詳細画面から追加できます。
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

/** 所属ノートを取得して表示するセクション（Credential 詳細用） */
export function RelatedNotesSection({ credentialId }: RelatedNotesSectionProps) {
  const [notes, setNotes] = useState<RelatedNote[]>([])

  useEffect(() => {
    const params = new URLSearchParams({ status: 'active', credentialId })

    fetch(`/api/notes?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('failed'))))
      .then((data) => setNotes(data.notes.map((n: RelatedNote) => ({
        id: n.id,
        title: n.title,
        status: n.status,
      }))))
      .catch(console.error)
  }, [credentialId])

  return (
    <section className="border rounded-lg p-5 bg-white">
      <h3 className="text-sm font-semibold text-gray-900 mb-3">所属ノート</h3>
      <NoteBadgeList notes={notes} />
    </section>
  )
}
