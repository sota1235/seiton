import { and, eq, inArray } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { organizationAllowedDomains } from '../schema/organization-allowed-domains'
import { organizations } from '../schema/organizations'
import { createAuditLog } from '../audit-log-helper'
import type { HumanActor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { isUniqueViolation } from './db-errors'

export class OrganizationServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'DOMAIN_TAKEN',
  ) {
    super(message)
    this.name = 'OrganizationServiceError'
  }
}

export async function listAllowedDomains(
  organizationId: string,
  executor: Pick<typeof db, 'select'> = db,
): Promise<string[]> {
  const rows = await executor
    .select({ domain: organizationAllowedDomains.domain })
    .from(organizationAllowedDomains)
    .where(eq(organizationAllowedDomains.organizationId, organizationId))
    .orderBy(organizationAllowedDomains.domain)
  return rows.map((row) => row.domain)
}

export type UpdateAllowedDomainsParams = {
  actor: HumanActor
  organizationId: string
  /** 許可するドメインの全体。`parseAllowedDomains`（@seiton/shared）で検証済みのものを渡す */
  domains: string[]
}

/** 許可するドメインを、渡した一覧に置き換える。すでに組織にいる人には影響しない */
export async function updateAllowedDomains({
  actor,
  organizationId,
  domains,
}: UpdateAllowedDomainsParams): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      // 同時に保存しても、監査ログの変更前後が食い違わないようにする
      await tx
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .for('no key update')

      const before = await listAllowedDomains(organizationId, tx)
      const removed = before.filter((domain) => !domains.includes(domain))
      const added = domains.filter((domain) => !before.includes(domain))
      if (removed.length === 0 && added.length === 0) return

      if (removed.length > 0) {
        await tx
          .delete(organizationAllowedDomains)
          .where(
            and(
              eq(organizationAllowedDomains.organizationId, organizationId),
              inArray(organizationAllowedDomains.domain, removed),
            ),
          )
      }
      if (added.length > 0) {
        await tx
          .insert(organizationAllowedDomains)
          .values(added.map((domain) => ({ id: createId(), organizationId, domain })))
      }
      await createAuditLog(
        {
          organizationId,
          actor,
          action: AUDIT_ACTIONS.ORGANIZATION_ALLOWED_DOMAINS_UPDATE,
          resourceType: RESOURCE_TYPES.ORGANIZATION,
          resourceId: organizationId,
          before: { domains: before },
          after: { domains },
        },
        tx,
      )
    })
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new OrganizationServiceError('ほかの組織が登録しているドメインが含まれています', 'DOMAIN_TAKEN')
    }
    throw err
  }
}
