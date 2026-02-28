import type { UserRole } from './types'

export type Permission =
  | 'integration:create'
  | 'integration:delete'
  | 'integration:trigger_scan'

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  admin: new Set<Permission>([
    'integration:create',
    'integration:delete',
    'integration:trigger_scan',
  ]),
  member: new Set<Permission>([]),
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission)
}

export function getPermissions(role: UserRole): Permission[] {
  return [...ROLE_PERMISSIONS[role]]
}
