import type { UserRole } from './types'

export type Resource = 'integration' | 'team' | 'inventory' | 'user' | 'settings'

export type Action =
  | 'create'
  | 'update'
  | 'delete'
  | 'trigger_scan'
  | 'manage_members'
  | 'manage_links'
  | 'manage_admins'
  | 'manage_roles'

type PermissionKey = `${Resource}:${Action}`

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<PermissionKey>> = {
  admin: new Set<PermissionKey>([
    'integration:create',
    'integration:delete',
    'integration:trigger_scan',
    'team:create',
    'team:update',
    'team:delete',
    'team:manage_members',
    'inventory:create',
    'inventory:update',
    'inventory:delete',
    'inventory:manage_links',
    'inventory:manage_admins',
    'user:manage_roles',
    'settings:create',
    'settings:update',
    'settings:delete',
  ]),
  member: new Set<PermissionKey>([
    'inventory:create',
    'inventory:update',
    'inventory:delete',
    'inventory:manage_links',
    'inventory:manage_admins',
  ]),
}

export function hasPermission(role: UserRole, resource: Resource, action: Action): boolean {
  const perms = ROLE_PERMISSIONS[role]
  if (!perms) return false
  const key: PermissionKey = `${resource}:${action}`
  return perms.has(key)
}

export function getPermissions(role: UserRole): { resource: Resource; action: Action }[] {
  const perms = ROLE_PERMISSIONS[role]
  if (!perms) return []
  return [...perms].map((key) => {
    const [resource, action] = key.split(':') as [Resource, Action]
    return { resource, action }
  })
}
