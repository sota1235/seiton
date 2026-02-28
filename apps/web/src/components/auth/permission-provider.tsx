'use client'

import { createContext, useContext, useMemo } from 'react'
import type { UserRole, Permission } from '@seiton/shared'

type PermissionContextValue = {
  role: UserRole
  permissions: Permission[]
  can: (permission: Permission) => boolean
}

const PermissionContext = createContext<PermissionContextValue | null>(null)

export function PermissionProvider({
  role,
  permissions,
  children,
}: {
  role: UserRole
  permissions: Permission[]
  children: React.ReactNode
}) {
  const value = useMemo(() => {
    const permSet = new Set(permissions)
    return {
      role,
      permissions,
      can: (p: Permission) => permSet.has(p),
    }
  }, [role, permissions])

  return (
    <PermissionContext.Provider value={value}>
      {children}
    </PermissionContext.Provider>
  )
}

export function usePermission(): PermissionContextValue {
  const ctx = useContext(PermissionContext)
  if (!ctx) {
    throw new Error('usePermission must be used within a PermissionProvider')
  }
  return ctx
}
