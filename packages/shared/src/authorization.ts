import type { UserRole } from './types'

export type Resource = 'integration' | 'team' | 'inventory' | 'user' | 'settings' | 'note'

export type Action =
  | 'create'
  | 'update'
  | 'delete'
  | 'trigger_scan'
  | 'view_scan_logs'
  | 'view_history'
  | 'manage_members'
  | 'manage_notifications'
  | 'manage_issue_labels'
  | 'manage_links'
  | 'manage_admins'
  | 'manage_roles'
  | 'invite'
  | 'manage_templates'

type PermissionKey = `${Resource}:${Action}`

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<PermissionKey>> = {
  admin: new Set<PermissionKey>([
    'integration:create',
    'integration:update',
    'integration:delete',
    'integration:trigger_scan',
    // スキャン履歴の閲覧は admin のみ（docs/specs/spec-scan-logs.md）
    'integration:view_scan_logs',
    // 接続設定の過去の値が残るため、変更履歴も admin のみ
    'integration:view_history',
    'team:create',
    'team:update',
    'team:delete',
    'team:manage_members',
    'team:manage_notifications',
    'team:manage_issue_labels',
    'inventory:create',
    'inventory:update',
    'inventory:delete',
    'inventory:manage_links',
    'inventory:manage_admins',
    'user:manage_roles',
    'user:invite',
    'user:delete',
    'settings:create',
    'settings:update',
    'settings:delete',
    'note:create',
    'note:update',
    'note:delete',
    'note:manage_members',
    'note:manage_admins',
    'note:manage_templates',
  ]),
  // note の変更系は member にも開放するが、「どのノートを変更できるか」は
  // サービス層のリソースレベルチェック（ノート管理者 or org admin）で絞る。
  // note:delete のみ org admin 限定（member はアーカイブで代替）
  // team:manage_notifications と team:manage_issue_labels も同じで、変更できるのは自分が所属するチームだけ
  //（team-service.ts の canManageTeam）
  member: new Set<PermissionKey>([
    'team:manage_notifications',
    'team:manage_issue_labels',
    'inventory:create',
    'inventory:update',
    'inventory:delete',
    'inventory:manage_links',
    'inventory:manage_admins',
    'note:create',
    'note:update',
    'note:manage_members',
    'note:manage_admins',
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
