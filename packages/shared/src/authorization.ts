import type { UserRole } from './types'

export type Permission =
  | 'integration:create'
  | 'integration:delete'
  | 'integration:trigger_scan'
  | 'team:create'
  | 'team:update'
  | 'team:delete'
  | 'team:manage_members'
  | 'inventory:create'
  | 'inventory:update'
  | 'inventory:delete'
  | 'inventory:manage_links'
  | 'inventory:manage_admins'

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  admin: new Set<Permission>([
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
  ]),
  member: new Set<Permission>([
    'inventory:create',
    'inventory:update',
    'inventory:delete',
    'inventory:manage_links',
    'inventory:manage_admins',
  ]),
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission)
}

export function getPermissions(role: UserRole): Permission[] {
  return [...ROLE_PERMISSIONS[role]]
}
