import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../index'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { auditLogs } from '../schema/audit-logs'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { integrations } from '../schema/integrations'
import { organizations } from '../schema/organizations'
import { scanLogs } from '../schema/scan-logs'
import type { AwsConnection } from './aws-role-audit'

function roleArnOf(config: unknown): string | null {
  const roleArn = (config as { roleArn?: unknown } | null)?.roleArn
  return typeof roleArn === 'string' ? roleArn : null
}

/**
 * AWS の接続を、全組織にわたって列挙する。
 * since より後のスキャンで見つかっていない行を、確かめていない行として数える。
 *
 * NOTE: 運用者の確認（システムコンテキスト）専用のクロステナントクエリ。
 * ユーザー起点の処理からは呼び出さないこと。
 */
export async function listAwsConnections(since: Date): Promise<AwsConnection[]> {
  const isAws = eq(integrations.type, 'aws')
  const [rows, locationCounts, credentialCounts, configUpdates, completedScans] = await Promise.all([
    db
      .select({
        integrationId: integrations.id,
        organizationId: integrations.organizationId,
        organizationName: organizations.name,
        displayName: integrations.displayName,
        status: integrations.status,
        config: integrations.config,
        createdAt: integrations.createdAt,
        lastScannedAt: integrations.lastScannedAt,
      })
      .from(integrations)
      .innerJoin(organizations, eq(organizations.id, integrations.organizationId))
      .where(isAws)
      .orderBy(integrations.createdAt, integrations.id),
    // Location は、スキャンで見つかるたびに last_seen_at が更新される
    db
      .select({
        integrationId: integrations.id,
        total: sql<number>`count(*)`.mapWith(Number),
        confirmed: sql<number>`count(*) filter (where ${identityLocations.lastSeenAt} >= ${since.toISOString()})`.mapWith(Number),
      })
      .from(identityLocations)
      .innerJoin(integrations, eq(integrations.id, identityLocations.integrationId))
      .where(isAws)
      .groupBy(integrations.id),
    // Credential は、スキャンのたびに issuer_synced_at が更新され、見つからなければ issuer_missing_since が入る
    db
      .select({
        integrationId: integrations.id,
        total: sql<number>`count(*)`.mapWith(Number),
        confirmed: sql<number>`count(*) filter (where ${identityCredentials.issuerMissingSince} is null and ${identityCredentials.issuerSyncedAt} >= ${since.toISOString()})`.mapWith(Number),
      })
      .from(identityCredentials)
      .innerJoin(integrations, eq(integrations.id, identityCredentials.sourceIntegrationId))
      .where(isAws)
      .groupBy(integrations.id),
    db
      .select({
        integrationId: integrations.id,
        before: auditLogs.before,
        after: auditLogs.after,
        at: auditLogs.createdAt,
      })
      .from(auditLogs)
      .innerJoin(integrations, eq(integrations.id, auditLogs.resourceId))
      .where(
        and(
          isAws,
          eq(auditLogs.resourceType, RESOURCE_TYPES.INTEGRATION),
          eq(auditLogs.action, AUDIT_ACTIONS.INTEGRATION_CONFIG_UPDATE),
        ),
      )
      .orderBy(auditLogs.createdAt, auditLogs.id),
    // 接続ごとに、最後に完了したスキャン。失敗・中断したスキャンは、ロールを確かめたことにならない
    db
      .selectDistinctOn([scanLogs.integrationId], {
        integrationId: integrations.id,
        startedAt: scanLogs.startedAt,
      })
      .from(scanLogs)
      .innerJoin(integrations, eq(integrations.id, scanLogs.integrationId))
      .where(and(isAws, inArray(scanLogs.status, ['success', 'partial'])))
      .orderBy(scanLogs.integrationId, desc(scanLogs.startedAt), desc(scanLogs.id)),
  ])

  const locations = new Map(locationCounts.map((row) => [row.integrationId, row]))
  const credentials = new Map(credentialCounts.map((row) => [row.integrationId, row]))
  const scanStartedAt = new Map(completedScans.map((row) => [row.integrationId, row.startedAt]))
  const roleArnChanges = new Map<string, AwsConnection['roleArnChanges']>()
  for (const update of configUpdates) {
    const from = roleArnOf((update.before as { config?: unknown } | null)?.config)
    const to = roleArnOf((update.after as { config?: unknown } | null)?.config)
    // リージョンだけの変更など、ロールが変わっていない更新は含めない
    if (from === to) continue
    roleArnChanges.set(update.integrationId, [...(roleArnChanges.get(update.integrationId) ?? []), { at: update.at, from }])
  }

  return rows.map(({ config, ...row }) => {
    const location = locations.get(row.integrationId) ?? { total: 0, confirmed: 0 }
    const credential = credentials.get(row.integrationId) ?? { total: 0, confirmed: 0 }
    return {
      ...row,
      roleArn: roleArnOf(config),
      roleArnChanges: roleArnChanges.get(row.integrationId) ?? [],
      lastScanStartedAt: scanStartedAt.get(row.integrationId) ?? null,
      locations: location.total,
      credentials: credential.total,
      unconfirmedLocations: location.total - location.confirmed,
      unconfirmedCredentials: credential.total - credential.confirmed,
    }
  })
}
