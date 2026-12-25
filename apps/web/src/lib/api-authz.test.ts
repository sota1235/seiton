import { describe, it, expect } from 'vitest'
import type { Resource, Action } from '@seiton/shared'
import type { AuthContext } from './api-auth'
import { requirePermission } from './api-authz'

function makeAuthCtx(role: 'admin' | 'member'): AuthContext {
  return { organizationId: 'org-1', userId: 'user-1', role }
}

type PermEntry = { resource: Resource; action: Action }

describe('requirePermission', () => {
  // --- admin: すべての Permission で null を返す ---
  it.each([
    { resource: 'integration', action: 'create' },
    { resource: 'integration', action: 'delete' },
    { resource: 'integration', action: 'trigger_scan' },
    { resource: 'integration', action: 'view_scan_logs' },
    { resource: 'team', action: 'create' },
    { resource: 'team', action: 'update' },
    { resource: 'team', action: 'delete' },
    { resource: 'team', action: 'manage_members' },
    { resource: 'inventory', action: 'create' },
    { resource: 'inventory', action: 'update' },
    { resource: 'inventory', action: 'delete' },
    { resource: 'inventory', action: 'manage_links' },
    { resource: 'inventory', action: 'manage_admins' },
    { resource: 'user', action: 'manage_roles' },
    { resource: 'user', action: 'deactivate' },
  ] satisfies PermEntry[])('admin が $resource:$action を持つ場合 null を返す', ({ resource, action }) => {
    expect(requirePermission(makeAuthCtx('admin'), resource, action)).toBeNull()
  })

  // --- member: admin-only Permission で 403 を返す ---
  it.each([
    { resource: 'integration', action: 'create' },
    { resource: 'integration', action: 'delete' },
    { resource: 'integration', action: 'trigger_scan' },
    { resource: 'integration', action: 'view_scan_logs' },
    { resource: 'team', action: 'create' },
    { resource: 'team', action: 'update' },
    { resource: 'team', action: 'delete' },
    { resource: 'team', action: 'manage_members' },
    { resource: 'user', action: 'manage_roles' },
    { resource: 'user', action: 'deactivate' },
  ] satisfies PermEntry[])('member が $resource:$action を持たない場合 403 を返す', async ({ resource, action }) => {
    const res = requirePermission(makeAuthCtx('member'), resource, action)
    expect(res).not.toBeNull()
    expect(res!.status).toBe(403)
    const body = await res!.json()
    expect(body).toEqual({ error: 'Forbidden' })
  })

  // --- member: inventory Permission で null を返す ---
  it.each([
    { resource: 'inventory', action: 'create' },
    { resource: 'inventory', action: 'update' },
    { resource: 'inventory', action: 'delete' },
    { resource: 'inventory', action: 'manage_links' },
    { resource: 'inventory', action: 'manage_admins' },
  ] satisfies PermEntry[])('member が $resource:$action を持つ場合 null を返す', ({ resource, action }) => {
    expect(requirePermission(makeAuthCtx('member'), resource, action)).toBeNull()
  })
})
