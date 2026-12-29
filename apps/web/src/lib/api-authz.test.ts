import { describe, it, expect } from 'vitest'
import type { AuthContext } from './api-auth'
import { requirePermission } from './api-authz'

function makeAuthCtx(role: 'admin' | 'member'): AuthContext {
  return { organizationId: 'org-1', userId: 'user-1', role, actor: { actorType: 'user', actorId: 'user-1' }, token: null }
}

// ロールごとに何を許すかは packages/shared の authorization.test.ts で確かめる
describe('requirePermission', () => {
  it('権限があれば null を返す', () => {
    expect(requirePermission(makeAuthCtx('admin'), 'user', 'manage_roles')).toBeNull()
  })

  it('権限がなければ 403 を返す', async () => {
    const res = requirePermission(makeAuthCtx('member'), 'user', 'manage_roles')

    expect(res?.status).toBe(403)
    expect(await res?.json()).toEqual({ error: 'Forbidden' })
  })
})
