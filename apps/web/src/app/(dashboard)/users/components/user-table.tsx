'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { formatDate } from '@/lib/utils'

export type UserTeam = {
  id: string
  name: string
}

export type UserItem = {
  id: string
  name: string
  email: string
  role: string
  createdAt: string
  teams: UserTeam[]
}

export type UserTableProps = {
  items: UserItem[]
  currentUserId?: string
  canManageRoles?: boolean
  onRoleChange?: () => void
}

function RoleBadge({ role }: { role: string }) {
  const isAdmin = role === 'admin'
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
        isAdmin
          ? 'bg-purple-100 text-purple-800'
          : 'bg-gray-100 text-gray-700'
      }`}
    >
      {isAdmin ? '管理者' : 'メンバー'}
    </span>
  )
}

function RoleSelect({ userId, currentRole, onRoleChange }: { userId: string; currentRole: string; onRoleChange?: () => void }) {
  const router = useRouter()
  const [updating, setUpdating] = useState(false)

  const handleChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newRole = e.target.value
    if (newRole === currentRole) return

    setUpdating(true)
    try {
      const res = await fetch(`/api/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: newRole }),
      })
      if (!res.ok) {
        const body = await res.json()
        alert(body.error || 'ロールの変更に失敗しました')
        return
      }
      onRoleChange?.()
      router.refresh()
    } catch {
      alert('ロールの変更に失敗しました')
    } finally {
      setUpdating(false)
    }
  }

  return (
    <select
      value={currentRole}
      onChange={handleChange}
      disabled={updating}
      className="border rounded px-2 py-1 text-xs bg-white disabled:opacity-50"
    >
      <option value="admin">管理者</option>
      <option value="member">メンバー</option>
    </select>
  )
}

function TeamBadges({ teams }: { teams: UserTeam[] }) {
  if (teams.length === 0) {
    return <span className="text-gray-400">--</span>
  }

  return (
    <div className="flex flex-wrap gap-1">
      {teams.map((team) => (
        <span
          key={team.id}
          className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800"
        >
          {team.name}
        </span>
      ))}
    </div>
  )
}

export function UserTable({ items, currentUserId, canManageRoles, onRoleChange }: UserTableProps) {
  if (items.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <p>ユーザーが見つかりませんでした。</p>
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
            <th className="text-left px-4 py-3 font-medium text-gray-600">ロール</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">所属チーム</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">作成日</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item) => (
            <tr key={item.id} className="hover:bg-gray-50 transition-colors">
              <td className="px-4 py-3 font-medium text-gray-900">
                {item.name}
              </td>
              <td className="px-4 py-3 text-gray-600">
                {item.email}
              </td>
              <td className="px-4 py-3">
                {canManageRoles && item.id !== currentUserId ? (
                  <RoleSelect userId={item.id} currentRole={item.role} onRoleChange={onRoleChange} />
                ) : (
                  <RoleBadge role={item.role} />
                )}
              </td>
              <td className="px-4 py-3">
                <TeamBadges teams={item.teams} />
              </td>
              <td className="px-4 py-3 text-gray-500 text-xs">
                {formatDate(item.createdAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
