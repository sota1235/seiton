import { describe, it, expect } from 'vitest'
import type { UserRole } from './types'
import type { Permission } from './authorization'
import { hasPermission, getPermissions } from './authorization'

const ALL_PERMISSIONS: Permission[] = [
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
]

const ADMIN_ONLY_PERMISSIONS: Permission[] = [
  'integration:create',
  'integration:delete',
  'integration:trigger_scan',
  'team:create',
  'team:update',
  'team:delete',
  'team:manage_members',
]

const MEMBER_PERMISSIONS: Permission[] = [
  'inventory:create',
  'inventory:update',
  'inventory:delete',
  'inventory:manage_links',
  'inventory:manage_admins',
]

describe('hasPermission', () => {
  it.each(ALL_PERMISSIONS)('admin は %s 権限を持つ', (permission) => {
    expect(hasPermission('admin', permission)).toBe(true)
  })

  it.each(ADMIN_ONLY_PERMISSIONS)('member は %s 権限を持たない', (permission) => {
    expect(hasPermission('member', permission)).toBe(false)
  })

  it.each(MEMBER_PERMISSIONS)('member は %s 権限を持つ', (permission) => {
    expect(hasPermission('member', permission)).toBe(true)
  })
})

describe('getPermissions', () => {
  it('admin の権限一覧を返す', () => {
    const permissions = getPermissions('admin')
    expect(permissions).toEqual(
      expect.arrayContaining(ALL_PERMISSIONS),
    )
    expect(permissions).toHaveLength(ALL_PERMISSIONS.length)
  })

  it('member の権限一覧を返す', () => {
    const permissions = getPermissions('member')
    expect(permissions).toEqual(
      expect.arrayContaining(MEMBER_PERMISSIONS),
    )
    expect(permissions).toHaveLength(MEMBER_PERMISSIONS.length)
  })

  it('全 UserRole に対して ROLE_PERMISSIONS が定義されている', () => {
    const roles: UserRole[] = ['admin', 'member']
    for (const role of roles) {
      expect(() => getPermissions(role)).not.toThrow()
    }
  })
})
