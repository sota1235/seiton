'use client'

import { Trash2 } from 'lucide-react'
import { formatDate } from '@/lib/utils'

export type TeamMember = {
  id: string
  userId: string
  name: string
  email: string
  joinedAt: string
}

export type TeamMemberListProps = {
  members: TeamMember[]
  /** 省略すると、削除の列を出さない（メンバーを変更する権限がないとき） */
  onRemove?: (userId: string) => void
  isRemoving?: boolean
}

export function TeamMemberList({ members, onRemove, isRemoving = false }: TeamMemberListProps) {
  if (members.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <p>メンバーがいません。</p>
      </div>
    )
  }

  return (
    <div className="border rounded-lg overflow-x-auto">
      <table className="min-w-[600px] w-full text-sm">
        <thead className="bg-gray-50 border-b">
          <tr>
            <th className="text-left px-4 py-3 font-medium text-gray-600">名前</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">メールアドレス</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">参加日</th>
            {onRemove && <th className="text-right px-4 py-3 font-medium text-gray-600">操作</th>}
          </tr>
        </thead>
        <tbody className="divide-y">
          {members.map((member) => (
            <tr key={member.id} className="hover:bg-gray-50 transition-colors">
              <td className="px-4 py-3 font-medium text-gray-900">{member.name}</td>
              <td className="px-4 py-3 text-gray-600">{member.email}</td>
              <td className="px-4 py-3 text-gray-500 text-xs">{formatDate(member.joinedAt)}</td>
              {onRemove && (
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => onRemove(member.userId)}
                    disabled={isRemoving}
                    className="text-gray-400 hover:text-red-500 transition-colors disabled:opacity-50"
                    title="メンバーを削除"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
