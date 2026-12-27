import { describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import { db, organizations, updateUserRole, users } from '@seiton/db'

async function createOrganizationWithAdmins(count: number) {
  const organizationId = createId()
  await db.insert(organizations).values({
    id: organizationId,
    name: `itest-org-${organizationId}`,
    domain: `itest-${organizationId}.example.com`,
  })
  const adminIds = Array.from({ length: count }, () => createId())
  await db.insert(users).values(
    adminIds.map((id) => ({ id, organizationId, email: `${id}@example.com`, name: 'admin', role: 'admin' as const })),
  )
  return { organizationId, adminIds }
}

describe('updateUserRole（実 DB）', () => {
  it('管理者が互いを同時に降格しても、1 人は管理者のまま残る', async () => {
    // 競合は毎回起きるとは限らないため、複数の組織で同時に試す
    const remaining = await Promise.all(
      Array.from({ length: 10 }, async () => {
        const { organizationId, adminIds } = await createOrganizationWithAdmins(2)
        const [a, b] = adminIds as [string, string]
        const demote = (actorId: string, targetUserId: string) =>
          updateUserRole({
            organizationId,
            targetUserId,
            newRole: 'member',
            actor: { actorType: 'user', actorId },
          })

        const results = await Promise.allSettled([demote(a, b), demote(b, a)])
        const rejected = results.filter((r) => r.status === 'rejected').map((r) => r.reason.code)
        const admins = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.organizationId, organizationId), eq(users.role, 'admin')))
        return { rejected, admins: admins.length }
      }),
    )

    expect(remaining).toEqual(Array.from({ length: 10 }, () => ({ rejected: ['LAST_ADMIN'], admins: 1 })))
  })
})
