'use client'

import { Trash2 } from 'lucide-react'
import { IconButton } from '@/components/ui/button'

export type TeamMember = {
  id: string
  userId: string
  name: string
  email: string
  joinedAt: string
}

export type TeamMemberListProps = {
  members: TeamMember[]
  /** 省略すると、外すボタンを出さない（メンバーを変更する権限がないとき） */
  onRemove?: (userId: string) => void
  isRemoving?: boolean
}

export function TeamMemberList({ members, onRemove, isRemoving = false }: TeamMemberListProps) {
  if (members.length === 0) {
    return <p className="text-sm text-muted-foreground">メンバーがいません。</p>
  }

  return (
    <ul className="divide-y">
      {members.map((member) => (
        <li key={member.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 text-sm">
            <span className="font-medium [overflow-wrap:anywhere]">{member.name}</span>
            <span className="text-muted-foreground [overflow-wrap:anywhere]">{member.email}</span>
          </div>
          {onRemove && (
            <IconButton
              label={`${member.name} をチームから外す`}
              icon={<Trash2 />}
              onClick={() => onRemove(member.userId)}
              disabled={isRemoving}
            />
          )}
        </li>
      ))}
    </ul>
  )
}
