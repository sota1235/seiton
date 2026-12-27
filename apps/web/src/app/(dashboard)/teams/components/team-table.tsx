'use client'

import { EmptyState } from '@/components/empty-state'
import { List, ListRow } from '@/components/ui/list'

export type TeamItem = {
  id: string
  name: string
  description: string | null
  createdAt: string
}

export type TeamTableProps = {
  items: TeamItem[]
}

export function TeamTable({ items }: TeamTableProps) {
  if (items.length === 0) {
    return (
      <EmptyState message="チームはまだありません。">
        <p className="mt-1 text-sm">チームを作ると、Credential やノートの担当をチーム単位で決められます。</p>
      </EmptyState>
    )
  }

  return (
    <List>
      {items.map((item) => (
        <ListRow key={item.id} href={`/teams/${item.id}`} title={item.name} description={item.description} />
      ))}
    </List>
  )
}
