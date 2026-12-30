import { describe, it, expect } from 'vitest'
import type { UserRole } from './types'
import type { Resource, Action } from './authorization'
import { hasPermission, getPermissions } from './authorization'

type PermissionEntry = { resource: Resource; action: Action }

const ALL_PERMISSIONS: PermissionEntry[] = [
  { resource: 'integration', action: 'create' },
  { resource: 'integration', action: 'update' },
  { resource: 'integration', action: 'delete' },
  { resource: 'integration', action: 'trigger_scan' },
  { resource: 'integration', action: 'view_scan_logs' },
  { resource: 'integration', action: 'view_history' },
  { resource: 'team', action: 'create' },
  { resource: 'team', action: 'update' },
  { resource: 'team', action: 'delete' },
  { resource: 'team', action: 'manage_members' },
  { resource: 'team', action: 'manage_notifications' },
  { resource: 'team', action: 'manage_issue_labels' },
  { resource: 'inventory', action: 'create' },
  { resource: 'inventory', action: 'update' },
  { resource: 'inventory', action: 'delete' },
  { resource: 'inventory', action: 'manage_links' },
  { resource: 'inventory', action: 'manage_admins' },
  { resource: 'user', action: 'manage_roles' },
  { resource: 'user', action: 'invite' },
  { resource: 'user', action: 'delete' },
  { resource: 'settings', action: 'create' },
  { resource: 'settings', action: 'update' },
  { resource: 'settings', action: 'delete' },
  { resource: 'note', action: 'create' },
  { resource: 'note', action: 'update' },
  { resource: 'note', action: 'delete' },
  { resource: 'note', action: 'manage_members' },
  { resource: 'note', action: 'manage_admins' },
  { resource: 'note', action: 'manage_templates' },
]

const ADMIN_ONLY_PERMISSIONS: PermissionEntry[] = [
  { resource: 'integration', action: 'create' },
  { resource: 'integration', action: 'update' },
  { resource: 'integration', action: 'delete' },
  { resource: 'integration', action: 'trigger_scan' },
  { resource: 'integration', action: 'view_scan_logs' },
  { resource: 'integration', action: 'view_history' },
  { resource: 'team', action: 'create' },
  { resource: 'team', action: 'update' },
  { resource: 'team', action: 'delete' },
  { resource: 'team', action: 'manage_members' },
  { resource: 'user', action: 'manage_roles' },
  { resource: 'user', action: 'invite' },
  { resource: 'user', action: 'delete' },
  { resource: 'settings', action: 'create' },
  { resource: 'settings', action: 'update' },
  { resource: 'settings', action: 'delete' },
  // note:delete は org admin 限定（member はアーカイブで代替）
  { resource: 'note', action: 'delete' },
  // テンプレートは組織共有の設定のため org admin 限定
  { resource: 'note', action: 'manage_templates' },
]

const MEMBER_PERMISSIONS: PermissionEntry[] = [
  { resource: 'team', action: 'manage_notifications' },
  { resource: 'team', action: 'manage_issue_labels' },
  { resource: 'inventory', action: 'create' },
  { resource: 'inventory', action: 'update' },
  { resource: 'inventory', action: 'delete' },
  { resource: 'inventory', action: 'manage_links' },
  { resource: 'inventory', action: 'manage_admins' },
  // note の変更系は member にも開放し、対象ノートの制限はサービス層で行う
  { resource: 'note', action: 'create' },
  { resource: 'note', action: 'update' },
  { resource: 'note', action: 'manage_members' },
  { resource: 'note', action: 'manage_admins' },
]

describe('hasPermission', () => {
  it.each(ALL_PERMISSIONS)('admin は $resource:$action 権限を持つ', ({ resource, action }) => {
    expect(hasPermission('admin', resource, action)).toBe(true)
  })

  it.each(ADMIN_ONLY_PERMISSIONS)('member は $resource:$action 権限を持たない', ({ resource, action }) => {
    expect(hasPermission('member', resource, action)).toBe(false)
  })

  it.each(MEMBER_PERMISSIONS)('member は $resource:$action 権限を持つ', ({ resource, action }) => {
    expect(hasPermission('member', resource, action)).toBe(true)
  })

  it('未知のロールは全拒否する', () => {
    expect(hasPermission('unknown' as UserRole, 'user', 'manage_roles')).toBe(false)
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

  it('未知のロールは空配列を返す', () => {
    expect(getPermissions('unknown' as UserRole)).toEqual([])
  })
})
