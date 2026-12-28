import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import { db, identityCredentials, identityLocations, integrations, organizations, servicePresets } from '@seiton/db'

/** 各スキャナの実 DB 統合テスト（*.integration.test.ts）で使う前提データの作成と読み取り */

export type IntegrationFixture = { organizationId: string; integrationId: string }

/** 組織と、接続済みのインテグレーションを作る */
export async function createIntegrationFixture(
  type: string,
  config: Record<string, unknown> = {},
): Promise<IntegrationFixture> {
  const preset = await db.query.servicePresets.findFirst({ where: eq(servicePresets.integrationType, type) })
  if (!preset) {
    throw new Error(`${type} のサービスプリセットが見つかりません。pnpm db:seed を実行してから統合テストを実行してください`)
  }

  const organizationId = createId()
  const integrationId = createId()
  await db.insert(organizations).values({ id: organizationId, name: `itest-org-${organizationId}` })
  await db.insert(integrations).values({
    id: integrationId,
    organizationId,
    type,
    status: 'active',
    displayName: `itest-${type}-${integrationId}`,
    config,
  })
  return { organizationId, integrationId }
}

/** Location の path を、台帳に残っているものとアーカイブされたものに分けて返す */
export async function locationPaths({ integrationId }: IntegrationFixture): Promise<{ active: string[]; archived: string[] }> {
  const rows = await db.query.identityLocations.findMany({
    where: eq(identityLocations.integrationId, integrationId),
  })
  return {
    active: rows.filter((row) => row.archivedAt === null).map((row) => row.path).sort(),
    archived: rows.filter((row) => row.archivedAt !== null).map((row) => row.path).sort(),
  }
}

/** Credential の識別子を、発行元にあるものと「発行元で見つからない」と記録されたものに分けて返す */
export async function credentialHints({ organizationId }: IntegrationFixture): Promise<{ present: string[]; missing: string[] }> {
  const rows = await db.query.identityCredentials.findMany({
    where: eq(identityCredentials.organizationId, organizationId),
  })
  const hints = (matched: typeof rows) => matched.map((row) => row.identifierHint ?? '').sort()
  return {
    present: hints(rows.filter((row) => row.issuerMissingSince === null)),
    missing: hints(rows.filter((row) => row.issuerMissingSince !== null)),
  }
}
