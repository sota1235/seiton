import { describe, it, expect } from 'vitest'
import type { AuthContext } from './api-auth'
import { requirePermission } from './api-authz'

function makeAuthCtx(role: 'admin' | 'member'): AuthContext {
  return { organizationId: 'org-1', userId: 'user-1', role }
}

describe('requirePermission', () => {
  // --- admin: すべての Permission で null を返す ---
  it.each([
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
  ] as const)('admin が %s を持つ場合 null を返す', (permission) => {
    expect(requirePermission(makeAuthCtx('admin'), permission)).toBeNull()
  })

  // --- member: admin-only Permission で 403 を返す ---
  it.each([
    'integration:create',
    'integration:delete',
    'integration:trigger_scan',
    'team:create',
    'team:update',
    'team:delete',
    'team:manage_members',
  ] as const)('member が %s を持たない場合 403 を返す', async (permission) => {
    const res = requirePermission(makeAuthCtx('member'), permission)
    expect(res).not.toBeNull()
    expect(res!.status).toBe(403)
    const body = await res!.json()
    expect(body).toEqual({ error: 'Forbidden' })
  })

  // --- member: inventory Permission で null を返す ---
  it.each([
    'inventory:create',
    'inventory:update',
    'inventory:delete',
    'inventory:manage_links',
    'inventory:manage_admins',
  ] as const)('member が %s を持つ場合 null を返す', (permission) => {
    expect(requirePermission(makeAuthCtx('member'), permission)).toBeNull()
  })
})
