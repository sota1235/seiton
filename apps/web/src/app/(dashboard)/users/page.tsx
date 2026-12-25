'use client'

import { useEffect, useState, useCallback } from 'react'
import { LoadingIndicator } from '@/components/loading-indicator'
import { hasPermission } from '@seiton/shared'
import type { UserRole } from '@seiton/shared'
import { UserTable } from './components/user-table'
import type { UserItem } from './components/user-table'

export default function UsersPage() {
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<UserItem[]>([])
  const [currentUserId, setCurrentUserId] = useState<string>()
  const [canManageRoles, setCanManageRoles] = useState(false)
  const [canDeactivate, setCanDeactivate] = useState(false)

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    try {
      // 既定では有効なユーザーだけが返る。この画面は無効化されたユーザーも表示する
      const res = await fetch('/api/users?includeDeactivated=true')
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      const role = data.currentUserRole as UserRole
      setItems(data.items)
      setCurrentUserId(data.currentUserId)
      setCanManageRoles(hasPermission(role, 'user', 'manage_roles'))
      setCanDeactivate(hasPermission(role, 'user', 'deactivate'))
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchUsers()
  }, [fetchUsers])

  return (
    <div className="p-4 sm:p-8 max-w-4xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold">Users</h2>
          <p className="text-sm text-muted-foreground mt-1">
            組織内のユーザー一覧
          </p>
        </div>
      </div>

      {loading ? (
        <LoadingIndicator />
      ) : (
        <UserTable
          items={items}
          currentUserId={currentUserId}
          canManageRoles={canManageRoles}
          canDeactivate={canDeactivate}
          onUsersChange={fetchUsers}
        />
      )}
    </div>
  )
}
