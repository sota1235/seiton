import { count, eq } from 'drizzle-orm'
import { db } from '../index'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { integrations } from '../schema/integrations'
import { organizations } from '../schema/organizations'
import type { AwsConnection } from './aws-role-audit'

/**
 * AWS の接続を、全組織にわたって列挙する。
 *
 * NOTE: 運用者の確認（システムコンテキスト）専用のクロステナントクエリ。
 * ユーザー起点の処理からは呼び出さないこと。
 */
export async function listAwsConnections(): Promise<AwsConnection[]> {
  const isAws = eq(integrations.type, 'aws')
  const [rows, locationCounts, credentialCounts] = await Promise.all([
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
    db
      .select({ integrationId: integrations.id, rows: count() })
      .from(identityLocations)
      .innerJoin(integrations, eq(integrations.id, identityLocations.integrationId))
      .where(isAws)
      .groupBy(integrations.id),
    db
      .select({ integrationId: integrations.id, rows: count() })
      .from(identityCredentials)
      .innerJoin(integrations, eq(integrations.id, identityCredentials.sourceIntegrationId))
      .where(isAws)
      .groupBy(integrations.id),
  ])

  const locations = new Map(locationCounts.map((row) => [row.integrationId, row.rows]))
  const credentials = new Map(credentialCounts.map((row) => [row.integrationId, row.rows]))
  return rows.map(({ config, ...row }) => {
    const roleArn = (config as { roleArn?: unknown } | null)?.roleArn
    return {
      ...row,
      roleArn: typeof roleArn === 'string' ? roleArn : null,
      locations: locations.get(row.integrationId) ?? 0,
      credentials: credentials.get(row.integrationId) ?? 0,
    }
  })
}
