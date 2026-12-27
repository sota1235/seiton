'use client'

import { useEffect, useState, useCallback } from 'react'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Page, PageHeader } from '@/components/ui/page'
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
    <Page width="wide">
      <PageHeader title="Users" />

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
    </Page>
  )
}
