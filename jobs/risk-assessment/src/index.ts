import { createId } from '@paralleldrive/cuid2'
import { and, eq, isNull } from 'drizzle-orm'
import {
  db,
  identityLocations,
  inboxItems,
  nhiLinks,
  policies,
  risks,
} from '@seiton/db'
import { type PolicyCondition, evaluateCondition } from './engine'
import { publishRiskFlagged } from './pubsub'

export type RiskAssessmentResult = {
  risksCreated: number
  risksResolved: number
  inboxItemsCreated: number
}

/**
 * 指定した Organization のすべての active な Location に対してポリシー評価を実行する。
 *
 * @param organizationId  対象の Organization ID
 */
export async function runRiskAssessment(
  organizationId: string,
): Promise<RiskAssessmentResult> {
  const result: RiskAssessmentResult = {
    risksCreated: 0,
    risksResolved: 0,
    inboxItemsCreated: 0,
  }

  // 有効なポリシーを取得
  const enabledPolicies = await db.query.policies.findMany({
    where: and(eq(policies.organizationId, organizationId), eq(policies.enabled, true)),
  })

  if (enabledPolicies.length === 0) {
    console.log(`[risk-assessment] No enabled policies for org ${organizationId}`)
    return result
  }

  // soft-delete されていない Location を取得（Substance 情報も JOIN）
  const locations = await db.query.identityLocations.findMany({
    where: and(
      eq(identityLocations.organizationId, organizationId),
      isNull(identityLocations.deletedAt),
    ),
    with: {
      nhiLinks: {
        with: { substance: true },
      },
    },
  })

  for (const location of locations) {
    const linkedSubstance = location.nhiLinks[0]?.substance ?? null
    const isLinked = location.nhiLinks.length > 0

    const ctx = {
      permissions: linkedSubstance?.permissions ?? null,
      lastRotatedAt: linkedSubstance?.lastRotatedAt ?? null,
      sensitivityLevel: linkedSubstance?.sensitivityLevel ?? null,
      substanceLinked: isLinked,
      substanceStatus: linkedSubstance?.status ?? null,
    }

    for (const policy of enabledPolicies) {
      const condition = policy.condition as PolicyCondition
      const violated = evaluateCondition(condition, ctx)

      const existingRisk = await db.query.risks.findFirst({
        where: and(
          eq(risks.locationId, location.id),
          eq(risks.policyId, policy.id),
        ),
      })

      if (violated) {
        if (!existingRisk) {
          // 新規リスク: risks に INSERT + inbox_items に INSERT
          const riskId = createId()
          await db.insert(risks).values({
            id: riskId,
            organizationId,
            locationId: location.id,
            substanceId: linkedSubstance?.id ?? null,
            policyId: policy.id,
            severity: policy.severity,
            status: 'open',
          })
          result.risksCreated++

          const inboxType = condition.field === 'substance_linked' ? 'unlinked' : 'risk'
          const title = buildInboxTitle(policy.name, location)

          const inboxItemId = createId()
          await db.insert(inboxItems).values({
            id: inboxItemId,
            organizationId,
            type: inboxType,
            status: 'open',
            severity: policy.severity,
            title,
            description: policy.description ?? null,
            locationId: location.id,
            substanceId: linkedSubstance?.id ?? null,
            riskId,
          })
          result.inboxItemsCreated++

          try {
            await publishRiskFlagged({
              organizationId,
              riskId,
              inboxItemId,
              locationId: location.id,
              substanceId: linkedSubstance?.id ?? null,
              policyName: policy.name,
              policyDescription: policy.description ?? null,
              severity: policy.severity as 'critical' | 'high' | 'medium' | 'low',
            })
          } catch (err) {
            console.error('[risk-assessment] Failed to publish risk-flagged:', err)
          }

          console.log(
            `[risk-assessment] New risk: policy="${policy.name}" location="${location.identifier}"`,
          )
        } else if (existingRisk.status === 'resolved') {
          // 以前は解消されたが再発した場合は open に戻す
          await db
            .update(risks)
            .set({ status: 'open', resolvedAt: null, resolvedBy: null, updatedAt: new Date() })
            .where(eq(risks.id, existingRisk.id))
          result.risksCreated++
        }
      } else if (existingRisk && existingRisk.status === 'open') {
        // リスクが解消された: risks と inbox_items を resolved に更新
        const now = new Date()
        await db
          .update(risks)
          .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
          .where(eq(risks.id, existingRisk.id))
        result.risksResolved++

        await db
          .update(inboxItems)
          .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
          .where(and(eq(inboxItems.riskId, existingRisk.id), eq(inboxItems.status, 'open')))
      }
    }
  }

  // unlinked の Inbox アイテムが既に resolved になっている（nhi_link が作られた）場合に
  // open なものが残っていれば解消する
  await resolveLinkedInboxItems(organizationId)

  console.log(
    `[risk-assessment] Done — risksCreated: ${result.risksCreated}, risksResolved: ${result.risksResolved}, inboxItemsCreated: ${result.inboxItemsCreated}`,
  )

  return result
}

/**
 * nhi_links が存在するにもかかわらず open な unlinked Inbox アイテムを resolved にする。
 */
async function resolveLinkedInboxItems(organizationId: string): Promise<void> {
  const openUnlinkedItems = await db.query.inboxItems.findMany({
    where: and(
      eq(inboxItems.organizationId, organizationId),
      eq(inboxItems.type, 'unlinked'),
      eq(inboxItems.status, 'open'),
    ),
  })

  for (const item of openUnlinkedItems) {
    if (!item.locationId) continue

    const link = await db.query.nhiLinks.findFirst({
      where: eq(nhiLinks.locationId, item.locationId),
    })

    if (link) {
      const now = new Date()
      await db
        .update(inboxItems)
        .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
        .where(eq(inboxItems.id, item.id))
    }
  }
}

function buildInboxTitle(
  policyName: string,
  location: { identifier: string; path: string },
): string {
  return `${policyName}: ${location.path}`
}

// CLI エントリーポイント
if (process.env['ORGANIZATION_ID']) {
  const organizationId = process.env['ORGANIZATION_ID']

  runRiskAssessment(organizationId)
    .then(() => process.exit(0))
    .catch(() => process.exit(1))
}
