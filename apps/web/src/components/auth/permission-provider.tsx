'use client'

import { createContext, useContext, useMemo } from 'react'
import type { UserRole, Resource, Action } from '@seiton/shared'

type PermissionEntry = { resource: Resource; action: Action }

type PermissionContextValue = {
  role: UserRole
  permissions: PermissionEntry[]
  can: (resource: Resource, action: Action) => boolean
}

const PermissionContext = createContext<PermissionContextValue | null>(null)

export function PermissionProvider({
  role,
  permissions,
  children,
}: {
  role: UserRole
  permissions: PermissionEntry[]
  children: React.ReactNode
}) {
  const value = useMemo(() => {
    const permSet = new Set(permissions.map((p) => `${p.resource}:${p.action}`))
    return {
      role,
      permissions,
      can: (resource: Resource, action: Action) => permSet.has(`${resource}:${action}`),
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
