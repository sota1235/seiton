'use client'

import { Trash2 } from 'lucide-react'

export type TeamMember = {
  id: string
  userId: string
  name: string
  email: string
  joinedAt: string
}

export type TeamMemberListProps = {
  members: TeamMember[]
  onRemove: (userId: string) => void
  isRemoving: boolean
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function TeamMemberList({ members, onRemove, isRemoving }: TeamMemberListProps) {
  if (members.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <p>メンバーがいません。</p>
      </div>
    )
  }

  return (
    <div className="border rounded-lg overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 border-b">
          <tr>
            <th className="text-left px-4 py-3 font-medium text-gray-600">名前</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">メールアドレス</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">参加日</th>
            <th className="text-right px-4 py-3 font-medium text-gray-600">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {members.map((member) => (
            <tr key={member.id} className="hover:bg-gray-50 transition-colors">
              <td className="px-4 py-3 font-medium text-gray-900">{member.name}</td>
              <td className="px-4 py-3 text-gray-600">{member.email}</td>
              <td className="px-4 py-3 text-gray-500 text-xs">{formatDate(member.joinedAt)}</td>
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
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
