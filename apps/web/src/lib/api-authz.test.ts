import { describe, it, expect } from 'vitest'
import type { AuthContext } from './api-auth'
import { requirePermission } from './api-authz'

function makeAuthCtx(role: 'admin' | 'member'): AuthContext {
  return { organizationId: 'org-1', userId: 'user-1', role }
}

describe('requirePermission', () => {
  it('admin が integration:create を持つ場合 null を返す', () => {
    expect(requirePermission(makeAuthCtx('admin'), 'integration:create')).toBeNull()
  })

  it('admin が integration:delete を持つ場合 null を返す', () => {
    expect(requirePermission(makeAuthCtx('admin'), 'integration:delete')).toBeNull()
  })

  it('admin が integration:trigger_scan を持つ場合 null を返す', () => {
    expect(requirePermission(makeAuthCtx('admin'), 'integration:trigger_scan')).toBeNull()
  })

  it('member が integration:create を持たない場合 403 を返す', async () => {
    const res = requirePermission(makeAuthCtx('member'), 'integration:create')
    expect(res).not.toBeNull()
    expect(res!.status).toBe(403)
    const body = await res!.json()
    expect(body).toEqual({ error: 'Forbidden' })
  })

  it('member が integration:delete を持たない場合 403 を返す', async () => {
    const res = requirePermission(makeAuthCtx('member'), 'integration:delete')
    expect(res).not.toBeNull()
    expect(res!.status).toBe(403)
  })

  it('member が integration:trigger_scan を持たない場合 403 を返す', async () => {
    const res = requirePermission(makeAuthCtx('member'), 'integration:trigger_scan')
    expect(res).not.toBeNull()
    expect(res!.status).toBe(403)
  })
})
