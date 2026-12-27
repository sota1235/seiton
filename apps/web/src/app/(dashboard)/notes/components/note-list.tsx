'use client'

import { EmptyState } from '@/components/empty-state'
import { Badge } from '@/components/ui/badge'
import { List, ListRow } from '@/components/ui/list'
import { noteCategoryLabel } from '@/lib/constants'
import { formatDate } from '@/lib/utils'

export type NoteListItem = {
  id: string
  title: string
  description: string | null
  category: string
  status: string
  ownerTeam: { id: string; name: string } | null
  credentialCount: number
  admins: { id: string; name: string }[]
  updatedAt: string
}

const MAX_ADMIN_NAMES = 3

function adminNames(admins: NoteListItem['admins']): string {
  const names = admins.slice(0, MAX_ADMIN_NAMES).map((admin) => admin.name).join(', ')
  return admins.length > MAX_ADMIN_NAMES ? `${names} ほか ${admins.length - MAX_ADMIN_NAMES} 人` : names
}

export type NoteListProps = {
  notes: NoteListItem[]
  /** 検索や絞り込みで 0 件になりうるか。0 件のときの案内を変える */
  isFiltered?: boolean
}

export function NoteList({ notes, isFiltered = false }: NoteListProps) {
  if (notes.length === 0) {
    return isFiltered ? (
      <EmptyState message="条件に合うノートがありません。" />
    ) : (
      <EmptyState message="使用中のノートはありません。">
        <p className="mt-1 text-sm">業務やシステムごとに Credential をまとめ、手順や担当を書き残せます。</p>
      </EmptyState>
    )
  }

  return (
    <List>
      {notes.map((note) => (
        <ListRow
          key={note.id}
          href={`/notes/${note.id}`}
          title={note.title}
          badge={note.status === 'archived' && <Badge>アーカイブ済み</Badge>}
          description={note.description}
          guidance={[
            noteCategoryLabel(note.category),
            note.ownerTeam && `管理チーム: ${note.ownerTeam.name}`,
            note.admins.length > 0 && `管理者: ${adminNames(note.admins)}`,
          ]
            .filter(Boolean)
            .join(' / ')}
          meta={
            <>
              <span>Credential {note.credentialCount} 件</span>
              <span>更新: {formatDate(note.updatedAt)}</span>
            </>
          }
        />
      ))}
    </List>
  )
}
