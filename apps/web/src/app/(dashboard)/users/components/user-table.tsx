'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { MoreHorizontal, Loader2, X } from 'lucide-react'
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

function ChangeRoleDialog({
  open,
  user,
  onClose,
  onRoleChange,
}: {
  open: boolean
  user: UserItem | null
  onClose: () => void
  onRoleChange?: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const router = useRouter()
  const [selectedRole, setSelectedRole] = useState('')
  const [updating, setUpdating] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      if (!dialog.open) dialog.showModal()
    } else {
      if (dialog.open) dialog.close()
    }
  }, [open])

  useEffect(() => {
    if (user) {
      setSelectedRole(user.role)
      setErrorMessage('')
    }
  }, [user])

  const handleCancel = useCallback((e: Event) => {
    e.preventDefault()
    onClose()
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!user || selectedRole === user.role) return

    setUpdating(true)
    setErrorMessage('')
    try {
      const res = await fetch(`/api/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: selectedRole }),
      })
      if (!res.ok) {
        const body = await res.json()
        setErrorMessage(body.error || 'ロールの変更に失敗しました')
        return
      }
      onRoleChange?.()
      router.refresh()
      onClose()
    } catch {
      setErrorMessage('ロールの変更に失敗しました')
    } finally {
      setUpdating(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-sm">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">ロールを変更</h3>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-600 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        {errorMessage && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {errorMessage}
          </div>
        )}
        <div>
          <p className="text-sm text-gray-600 mb-3">
            <span className="font-medium text-gray-900">{user?.name}</span> のロールを変更します。
          </p>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            ロール
          </label>
          <select
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          >
            <option value="admin">管理者</option>
            <option value="member">メンバー</option>
          </select>
        </div>

        <div className="flex items-center gap-2 justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={updating || !user || selectedRole === user.role}
            className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            {updating ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                変更中...
              </span>
            ) : (
              '変更する'
            )}
          </button>
        </div>
      </form>
    </dialog>
  )
}

type ActionMenu = {
  user: UserItem
  top: number
  left: number
}

export function UserTable({ items, currentUserId, canManageRoles, onRoleChange }: UserTableProps) {
  const [dialogUser, setDialogUser] = useState<UserItem | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [actionMenu, setActionMenu] = useState<ActionMenu | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!actionMenu) return

    function handleMouseDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActionMenu(null)
      }
    }

    document.addEventListener('mousedown', handleMouseDown)
    return () => document.removeEventListener('mousedown', handleMouseDown)
  }, [actionMenu])

  function handleToggleMenu(user: UserItem, buttonEl: HTMLButtonElement) {
    if (actionMenu?.user.id === user.id) {
      setActionMenu(null)
      return
    }
    const rect = buttonEl.getBoundingClientRect()
    setActionMenu({
      user,
      top: rect.bottom + 4,
      left: rect.right - 160,
    })
  }

  function handleOpenChangeRole(user: UserItem) {
    setActionMenu(null)
    setDialogUser(user)
    setDialogOpen(true)
  }

  function handleCloseDialog() {
    setDialogOpen(false)
  }

  if (items.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <p>ユーザーが見つかりませんでした。</p>
      </div>
    )
  }

  return (
    <div className="relative">
      <div className="border rounded-lg overflow-x-auto">
        <table className="min-w-[800px] w-full text-sm">
          <thead className="bg-gray-50 border-b">
            <tr>
              <th className="text-left px-4 py-3 font-medium text-gray-600">名前</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">メールアドレス</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">ロール</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">所属チーム</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">作成日</th>
              {canManageRoles && (
                <th className="px-4 py-3 w-10" />
              )}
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
                  <RoleBadge role={item.role} />
                </td>
                <td className="px-4 py-3">
                  <TeamBadges teams={item.teams} />
                </td>
                <td className="px-4 py-3 text-gray-500 text-xs">
                  {formatDate(item.createdAt)}
                </td>
                {canManageRoles && (
                  <td className="px-4 py-3">
                    {item.id !== currentUserId && (
                      <button
                        onClick={(e) => handleToggleMenu(item, e.currentTarget)}
                        className="p-1 rounded hover:bg-gray-100 transition-colors text-gray-400 hover:text-gray-600"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {actionMenu && (
        <div
          ref={menuRef}
          className="fixed w-40 bg-white border rounded-md shadow-lg z-50"
          style={{ top: actionMenu.top, left: actionMenu.left }}
        >
          <button
            onClick={() => handleOpenChangeRole(actionMenu.user)}
            className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
          >
            ロールを変更する
          </button>
        </div>
      )}

      <ChangeRoleDialog
        open={dialogOpen}
        user={dialogUser}
        onClose={handleCloseDialog}
        onRoleChange={onRoleChange}
      />
    </div>
  )
}
