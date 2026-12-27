import { describe, it, expect, beforeAll } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { eq, like, notLike } from 'drizzle-orm'
import {
  db,
  organizations,
  services,
  locationTypes,
  integrations,
  identityLocations,
} from '@seiton/db'
import { clearLocationArchivedReason, escapeLikePattern, softDeleteMissingLocations, upsertScannedLocation } from './scan-helpers'

/**
 * softDeleteMissingLocations の実 DB 統合テスト。
 *
 * この関数は「スキャンで検出されなかった location をアーカイブする」プロダクトで
 * 最も破壊的な処理であり、notInArray / notLike の SQL 的な相互作用は
 * モック DB の単体テストでは検証できないため、実 PostgreSQL に対して確認する。
 * 実行には migration 適用済みの DB が必要（vitest.integration.config.ts が接続先を設定する）。
 */

type Fixture = {
  organizationId: string
  serviceId: string
  typeId: string
  integrationId: string
}

async function createFixture(): Promise<Fixture> {
  const organizationId = createId()
  const serviceId = createId()
  const typeId = createId()
  const integrationId = createId()

  await db.insert(organizations).values({
    id: organizationId,
    name: `itest-org-${organizationId}`,
    domain: `itest-${organizationId}.example.com`,
  })
  await db.insert(services).values({
    id: serviceId,
    organizationId,
    name: `itest-svc-${serviceId}`,
  })
  await db.insert(locationTypes).values({
    id: typeId,
    serviceId,
    name: 'Repository',
  })
  await db.insert(integrations).values({
    id: integrationId,
    organizationId,
    type: 'github',
    status: 'active',
    displayName: `itest-int-${integrationId}`,
    config: {},
  })

  return { organizationId, serviceId, typeId, integrationId }
}

async function insertLocation(
  fixture: Fixture,
  identifier: string,
  overrides: { integrationId?: string; archivedAt?: Date } = {},
): Promise<string> {
  const id = createId()
  await db.insert(identityLocations).values({
    id,
    organizationId: fixture.organizationId,
    integrationId: overrides.integrationId ?? fixture.integrationId,
    serviceId: fixture.serviceId,
    typeId: fixture.typeId,
    identifier,
    path: identifier,
    ...(overrides.archivedAt ? { archivedAt: overrides.archivedAt } : {}),
  })
  return id
}

async function getArchivedReason(locationId: string) {
  const row = await db.query.identityLocations.findFirst({
    where: eq(identityLocations.id, locationId),
  })
  expect(row).toBeDefined()
  return row!.archivedReason
}

async function getArchivedAt(locationId: string): Promise<Date | null> {
  const row = await db.query.identityLocations.findFirst({
    where: eq(identityLocations.id, locationId),
  })
  expect(row).toBeDefined()
  return row!.archivedAt
}

function run(params: Parameters<typeof softDeleteMissingLocations>[1]): Promise<number> {
  return db.transaction((tx) => softDeleteMissingLocations(tx, params))
}

describe('softDeleteMissingLocations（実 DB）', () => {
  beforeAll(async () => {
    // 接続確認を兼ねる。失敗した場合は DB 未起動 or マイグレーション未適用
    await db.query.organizations.findFirst()
  })

  it('検出されなかった location だけをアーカイブし、検出済みと他インテグレーションは触らない', async () => {
    const fixture = await createFixture()
    const other = await createFixture()
    const seenId = await insertLocation(fixture, 'repo:org/app:KEPT')
    const missingId = await insertLocation(fixture, 'repo:org/app:GONE')
    const otherId = await insertLocation(other, 'repo:org/app:GONE')

    const deleted = await run({
      integrationId: fixture.integrationId,
      seenIdentifiers: ['repo:org/app:KEPT'],
    })

    expect(deleted).toBe(1)
    expect(await getArchivedAt(seenId)).toBeNull()
    expect(await getArchivedAt(missingId)).not.toBeNull()
    expect(await getArchivedAt(otherId)).toBeNull()
  })

  it('seenIdentifiers が空の場合は全件検出されなかったとして扱う', async () => {
    const fixture = await createFixture()
    const a = await insertLocation(fixture, 'repo:org/app:A')
    const b = await insertLocation(fixture, 'repo:org/app:B')

    const deleted = await run({
      integrationId: fixture.integrationId,
      seenIdentifiers: [],
    })

    expect(deleted).toBe(2)
    expect(await getArchivedAt(a)).not.toBeNull()
    expect(await getArchivedAt(b)).not.toBeNull()
  })

  it('アーカイブ済みの行は対象外で、最初のアーカイブ時刻を保持する', async () => {
    const fixture = await createFixture()
    const firstArchivedAt = new Date('2026-01-01T00:00:00Z')
    const archivedId = await insertLocation(fixture, 'repo:org/app:OLD', {
      archivedAt: firstArchivedAt,
    })

    const deleted = await run({
      integrationId: fixture.integrationId,
      seenIdentifiers: [],
    })

    expect(deleted).toBe(0)
    expect(await getArchivedAt(archivedId)).toEqual(firstArchivedAt)
  })

  it('excludeConditions の LIKE パターンはエスケープされ、名前が近い別リソースまで除外しない', async () => {
    const fixture = await createFixture()
    // 取得に失敗したリポジトリ org/my_app の location は除外（= アーカイブしない）。
    // `_` を生のまま埋め込むと任意 1 文字にマッチし、org/myXapp まで除外（削除漏れ）してしまう
    const failedRepoId = await insertLocation(fixture, 'github_repo_secret:org/my_app:SECRET')
    const similarNameId = await insertLocation(fixture, 'github_repo_secret:org/myXapp:SECRET')

    const deleted = await run({
      integrationId: fixture.integrationId,
      seenIdentifiers: [],
      excludeConditions: [
        notLike(
          identityLocations.identifier,
          `github_repo_secret:${escapeLikePattern('org/my_app')}:%`,
        ),
      ],
    })

    expect(deleted).toBe(1)
    expect(await getArchivedAt(failedRepoId)).toBeNull()
    expect(await getArchivedAt(similarNameId)).not.toBeNull()
  })
})

describe('API が無効化された Location のアーカイブ（実 DB）', () => {
  const pattern = (projectId: string) => `gcp_secret_manager:${escapeLikePattern(projectId)}:%`

  async function archiveDisabled(fixture: Fixture, projectId: string) {
    return run({
      integrationId: fixture.integrationId,
      seenIdentifiers: [],
      onlyCondition: like(identityLocations.identifier, pattern(projectId)),
      archivedReason: 'api_disabled',
    })
  }

  const clear = (fixture: Fixture, excludeConditions: Parameters<typeof clearLocationArchivedReason>[1]['excludeConditions'] = []) =>
    db.transaction((tx) =>
      clearLocationArchivedReason(tx, { integrationId: fixture.integrationId, reason: 'api_disabled', excludeConditions }),
    )

  it('対象のプロジェクトの Location だけを、理由を付けてアーカイブする', async () => {
    const fixture = await createFixture()
    const disabledId = await insertLocation(fixture, 'gcp_secret_manager:my-app:KEY')
    const otherId = await insertLocation(fixture, 'gcp_secret_manager:my-app-2:KEY')

    expect(await archiveDisabled(fixture, 'my-app')).toBe(1)

    expect(await getArchivedAt(disabledId)).not.toBeNull()
    expect(await getArchivedReason(disabledId)).toBe('api_disabled')
    expect(await getArchivedAt(otherId)).toBeNull()
  })

  it('API が有効に戻って再び見つかれば、復元して理由も消す', async () => {
    const fixture = await createFixture()
    const id = await insertLocation(fixture, 'gcp_secret_manager:my-app:KEY')
    await archiveDisabled(fixture, 'my-app')

    await db.transaction((tx) =>
      upsertScannedLocation(tx, {
        organizationId: fixture.organizationId,
        integrationId: fixture.integrationId,
        type: { serviceId: fixture.serviceId, typeId: fixture.typeId },
        identifier: 'gcp_secret_manager:my-app:KEY',
        path: 'my-app/KEY',
        configUrl: null,
        rawMetadata: {},
      }),
    )

    expect(await getArchivedAt(id)).toBeNull()
    expect(await getArchivedReason(id)).toBeNull()
  })

  it('API が有効に戻っても見つからなければ、理由だけを消してアーカイブのままにする', async () => {
    const fixture = await createFixture()
    const id = await insertLocation(fixture, 'gcp_secret_manager:my-app:KEY')
    await archiveDisabled(fixture, 'my-app')

    await clear(fixture, [notLike(identityLocations.identifier, pattern('my-app'))])
    expect(await getArchivedReason(id)).toBe('api_disabled')

    await clear(fixture)
    expect(await getArchivedReason(id)).toBeNull()
    expect(await getArchivedAt(id)).not.toBeNull()
  })
})
