'use client'

import { EmptyState } from '@/components/empty-state'
import { NoteCard } from './note-card'
import type { NoteListItem } from './note-card'

export type NoteListProps = {
  notes: NoteListItem[]
}

export function NoteList({ notes }: NoteListProps) {
  if (notes.length === 0) {
    return (
      <EmptyState message="ノートが見つかりませんでした。">
        <p className="text-xs mt-1">
          複数の Credential / Location を束ねて管理するにはノートを作成してください。
        </p>
      </EmptyState>
    )
  }

  return (
    <div className="space-y-3">
      {notes.map((note) => (
        <NoteCard key={note.id} note={note} />
      ))}
    </div>
  )
}
