'use client'

import { useEffect, useState, useCallback } from 'react'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { hasPermission } from '@seiton/shared'
import type { UserRole } from '@seiton/shared'
import { UserTable } from './components/user-table'
import type { UserItem } from './components/user-table'

export default function UsersPage() {
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [items, setItems] = useState<UserItem[]>([])
  const [currentUserId, setCurrentUserId] = useState<string>()
  const [canManageRoles, setCanManageRoles] = useState(false)

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    setLoadFailed(false)
    try {
      const res = await fetch('/api/users')
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setItems(data.items)
      setCurrentUserId(data.currentUserId)
      setCanManageRoles(
        hasPermission(data.currentUserRole as UserRole, 'user', 'manage_roles'),
      )
    } catch (err) {
      console.error(err)
      setLoadFailed(true)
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
      ) : loadFailed ? (
        <LoadError onRetry={fetchUsers} />
      ) : (
        <UserTable
          items={items}
          currentUserId={currentUserId}
          canManageRoles={canManageRoles}
          onRoleChange={fetchUsers}
        />
      )}
    </div>
  )
}
