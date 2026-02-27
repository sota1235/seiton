import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import { db, organizations, policies } from '../index'

const BASELINE_POLICIES = [
  {
    name: 'Owner 権限禁止',
    description: 'roles/owner 相当の過剰権限が付与されているシークレットを検知する',
    severity: 'critical',
    condition: { field: 'permission', operator: 'contains', value: 'roles/owner' },
  },
  {
    name: 'Admin 権限禁止',
    description: 'admin 相当の過剰権限が付与されているシークレットを検知する',
    severity: 'high',
    condition: { field: 'permission', operator: 'contains', value: 'admin' },
  },
  {
    name: '90日ローテーション未実施',
    description: '90日以上ローテーションされていないシークレットを検知する',
    severity: 'medium',
    condition: { field: 'days_since_rotation', operator: 'greater_than', value: 90 },
  },
  {
    name: '未紐付け NHI',
    description: 'スキャンで検出されたが Substance が未登録のシークレットを検知する',
    severity: 'low',
    condition: { field: 'substance_linked', operator: 'equals', value: false },
  },
] as const

export async function seedBaselinePolicies(): Promise<void> {
  const orgs = await db.select().from(organizations)

  for (const org of orgs) {
    for (const policy of BASELINE_POLICIES) {
      const existing = await db.query.policies.findFirst({
        where: and(eq(policies.organizationId, org.id), eq(policies.name, policy.name)),
      })

      if (existing) {
        console.log(`[seed] Skipping existing policy "${policy.name}" for org ${org.id}`)
        continue
      }

      await db.insert(policies).values({
        id: createId(),
        organizationId: org.id,
        name: policy.name,
        description: policy.description,
        type: 'baseline',
        enabled: true,
        severity: policy.severity,
        condition: policy.condition,
      })

      console.log(`[seed] Created policy "${policy.name}" for org ${org.id}`)
    }
  }
}
