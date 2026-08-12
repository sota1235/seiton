'use client'

import { NoteCard } from './note-card'
import type { NoteListItem } from './note-card'

export type NoteListProps = {
  notes: NoteListItem[]
}

export function NoteList({ notes }: NoteListProps) {
  if (notes.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <p>ノートが見つかりませんでした。</p>
        <p className="text-xs mt-1">
          複数の Credential / Location を束ねて管理するにはノートを作成してください。
        </p>
      </div>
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
