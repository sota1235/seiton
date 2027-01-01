import { expect, type APIRequestContext, type Page } from '@playwright/test'
import { and, count, eq, ne } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import {
  E2E_ADMIN_USER,
  E2E_CREDENTIALS_DB_URL,
  E2E_DATABASE_URL,
  E2E_MEMBER_USER,
  E2E_ORG,
  type E2EUser,
} from './env'

/**
 * E2E テスト用ヘルパー。
 * テストの前提データ（サービス・Credential 等）は認証済みの API 経由で作成し、
 * テスト対象の操作のみを UI で実行する。
 * 並列実行でもテスト同士が干渉しないよう、名前は uniqueName で一意にする。
 */

export function uniqueName(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

async function postJson<T>(
  request: APIRequestContext,
  url: string,
  data: Record<string, unknown>,
): Promise<T> {
  const res = await request.post(url, { data })
  expect(res.status(), `POST ${url} failed: ${await res.text()}`).toBe(201)
  return (await res.json()) as T
}

export type ServiceFixture = {
  serviceId: string
  serviceName: string
  keyTypeId: string
  keyTypeName: string
  locationTypeId: string
  locationTypeName: string
}

/**
 * カスタムサービス + キータイプ + ロケーションタイプを API で作成する。
 * E2E 組織はサービス定義が空のため、Inventory 系のテストはこれで前提を整える。
 */
export async function createServiceFixture(request: APIRequestContext): Promise<ServiceFixture> {
  const serviceName = uniqueName('Svc')
  const keyTypeName = 'API Key'
  const locationTypeName = 'Repository'

  const { service } = await postJson<{ service: { id: string } }>(
    request,
    '/api/settings/services',
    { name: serviceName },
  )
  const { keyType } = await postJson<{ keyType: { id: string } }>(
    request,
    `/api/settings/services/${service.id}/key-types`,
    { name: keyTypeName },
  )
  const { type: locationType } = await postJson<{ type: { id: string } }>(
    request,
    `/api/settings/services/${service.id}/location-types`,
    { name: locationTypeName },
  )

  return {
    serviceId: service.id,
    serviceName,
    keyTypeId: keyType.id,
    keyTypeName,
    locationTypeId: locationType.id,
    locationTypeName,
  }
}

export async function createCredential(
  request: APIRequestContext,
  fixture: ServiceFixture,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string }> {
  const { credential } = await postJson<{ credential: { id: string } }>(
    request,
    '/api/inventory/credentials',
    {
      serviceId: fixture.serviceId,
      keyTypeId: fixture.keyTypeId,
      purpose: uniqueName('purpose'),
      ...overrides,
    },
  )
  return credential
}

export async function createLocation(
  request: APIRequestContext,
  fixture: ServiceFixture,
  identifier: string,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string }> {
  const { location } = await postJson<{ location: { id: string } }>(
    request,
    '/api/inventory/locations',
    {
      identifier,
      serviceId: fixture.serviceId,
      typeId: fixture.locationTypeId,
      ...overrides,
    },
  )
  return location
}

export async function createTeam(
  request: APIRequestContext,
  name: string,
): Promise<{ id: string }> {
  const { team } = await postJson<{ team: { id: string } }>(request, '/api/teams', {
    name,
    description: '',
  })
  return team
}

/**
 * ユーザーのロールを API で設定する。
 * ロール変更テストが共有ユーザーを書き換えるため、テスト前にベースラインへ戻すのに使う。
 */
export async function setUserRole(
  request: APIRequestContext,
  userId: string,
  role: 'admin' | 'member',
): Promise<void> {
  const res = await request.patch(`/api/users/${userId}`, { data: { role } })
  expect(res.status(), `PATCH /api/users/${userId} failed: ${await res.text()}`).toBe(200)
}

export async function createNote(
  request: APIRequestContext,
  title: string,
): Promise<{ id: string }> {
  const { note } = await postJson<{ note: { id: string } }>(request, '/api/notes', { title })
  return note
}

/**
 * DB へ直接クエリを実行する（接続は自前で張って閉じる。global-setup と同じ方式）。
 * スキャン履歴のようにアプリの API では作成できない前提データの投入に使う。
 */
async function withDirectDb<T>(
  fn: (db: ReturnType<typeof drizzle>) => Promise<T>,
): Promise<T> {
  // @seiton/db は import 時に DATABASE_URL を検証するため、helpers の利用側が
  // 読み込む前に設定しておく
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const client = postgres(E2E_DATABASE_URL, { max: 1 })
  try {
    return await fn(drizzle(client))
  } finally {
    await client.end()
  }
}

/**
 * スキャン履歴なしのインテグレーションを DB へ直接投入する。
 */
export async function seedIntegrationOnly(
  displayName: string,
  type: 'github' | 'aws' = 'github',
): Promise<{ integrationId: string }> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { integrations } = await import('@seiton/db')
  const integrationId = uniqueName('e2e-int')

  await withDirectDb(async (db) => {
    await db.insert(integrations).values({
      id: integrationId,
      organizationId: E2E_ORG.id,
      type,
      status: 'active',
      displayName,
      config: {},
    })
  })

  return { integrationId }
}

/**
 * スキャン履歴の前提データを DB へ直接投入する。
 * スキャン実行は外部サービス（GitHub API 等）に依存するため、E2E では
 * 実行せずに integrations / scan_logs / scan_log_entries を直接作成する。
 */
export async function seedIntegrationWithScanLogs(displayName: string): Promise<{
  integrationId: string
  failedLogId: string
  failedErrorMessage: string
}> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { integrations, scanLogs, scanLogEntries } = await import('@seiton/db')

  const integrationId = uniqueName('e2e-int')
  const successLogId = uniqueName('e2e-log-ok')
  const failedLogId = uniqueName('e2e-log-ng')
  const failedErrorMessage = 'GitHub App の認証に失敗しました（E2E fixture）'
  const now = Date.now()

  await withDirectDb(async (db) => {
    // 複数テーブルへの書き込みのため、途中で失敗しても中途半端な行が残らないようにする
    await db.transaction(async (tx) => {
      await tx.insert(integrations).values({
        id: integrationId,
        organizationId: E2E_ORG.id,
        type: 'github',
        status: 'active',
        displayName,
        config: {},
        lastScannedAt: new Date(now - 60 * 60 * 1000),
      })

      await tx.insert(scanLogs).values([
        {
          id: successLogId,
          organizationId: E2E_ORG.id,
          integrationId,
          status: 'success',
          trigger: 'scheduled',
          locationsFound: 5,
          locationsNew: 2,
          locationsUpdated: 3,
          locationsDeleted: 0,
          summary: [
            { resource: 'github_secrets', found: 5, created: 2, updated: 3, deleted: 0 },
            { resource: 'github_deploy_keys', found: 1, credentialsCreated: 1 },
          ],
          startedAt: new Date(now - 60 * 60 * 1000),
          finishedAt: new Date(now - 60 * 60 * 1000 + 65 * 1000),
        },
        {
          id: failedLogId,
          organizationId: E2E_ORG.id,
          integrationId,
          status: 'failed',
          trigger: 'manual',
          triggeredBy: E2E_ADMIN_USER.id,
          errorMessage: failedErrorMessage,
          startedAt: new Date(now - 60 * 1000),
          finishedAt: new Date(now - 30 * 1000),
        },
      ])

      await tx.insert(scanLogEntries).values([
        {
          id: uniqueName('e2e-entry-1'),
          organizationId: E2E_ORG.id,
          scanLogId: failedLogId,
          sequence: 1,
          level: 'info',
          message: 'GitHub インテグレーションのスキャンを開始しました',
          context: null,
        },
        {
          id: uniqueName('e2e-entry-2'),
          organizationId: E2E_ORG.id,
          scanLogId: failedLogId,
          sequence: 2,
          level: 'error',
          message: `スキャンが失敗しました: ${failedErrorMessage}`,
          context: null,
        },
      ])
    })
  })

  return { integrationId, failedLogId, failedErrorMessage }
}

/**
 * Credential の発行元同期列（issuer_* / source_integration_id）を DB へ直接設定する。
 * これらの列はスキャナ専用でアプリの API からは書き込めないため、
 * 発行元同期の状態を前提とするテスト（アーカイブガード・発行元系タスク等）は
 * スキャナが書くのと同じ列を直接更新して再現する。
 * undefined のフィールドは変更しない（null は NULL として書き込む）。
 */
export async function seedCredentialIssuerState(
  credentialId: string,
  state: {
    sourceIntegrationId?: string | null
    issuerStatus?: string | null
    issuerMissingSince?: Date | null
    issuerExpiresAt?: Date | null
  },
): Promise<void> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { identityCredentials } = await import('@seiton/db')

  await withDirectDb(async (db) => {
    await db
      .update(identityCredentials)
      .set({
        ...(state.sourceIntegrationId !== undefined
          ? { sourceIntegrationId: state.sourceIntegrationId }
          : {}),
        ...(state.issuerStatus !== undefined ? { issuerStatus: state.issuerStatus } : {}),
        ...(state.issuerMissingSince !== undefined
          ? { issuerMissingSince: state.issuerMissingSince }
          : {}),
        ...(state.issuerExpiresAt !== undefined ? { issuerExpiresAt: state.issuerExpiresAt } : {}),
        issuerSyncedAt: new Date(),
      })
      .where(eq(identityCredentials.id, credentialId))
  })
}

/**
 * 手動作成した Location をインテグレーション由来（integration_id あり）に付け替える。
 * スキャナ検出の Location はアプリの API では作成できないため、
 * 「切断済み連携由来」タスクなどの前提データ作成に使う。
 */
export async function assignLocationToIntegration(
  locationId: string,
  integrationId: string,
): Promise<void> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { identityLocations } = await import('@seiton/db')

  await withDirectDb(async (db) => {
    await db
      .update(identityLocations)
      .set({ integrationId })
      .where(eq(identityLocations.id, locationId))
  })
}

/** 再スキャンで見つかったときのように、Location の最終スキャンの日時だけを進める（進めるのはスキャナだけ） */
export async function markLocationSeen(locationId: string): Promise<void> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { identityLocations } = await import('@seiton/db')

  await withDirectDb(async (db) => {
    await db
      .update(identityLocations)
      .set({ lastSeenAt: new Date(Date.now() + 60_000) })
      .where(eq(identityLocations.id, locationId))
  })
}

/** 接続先のラベルから、オーナーチームと管理者が設定された Location にする（書けるのはスキャナだけ） */
export async function seedLocationOwnersFromLabels(
  locationId: string,
  owners: { teamId: string; adminUserId: string },
): Promise<void> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { identityLocations, locationAdmins } = await import('@seiton/db')

  await withDirectDb(async (db) => {
    await db
      .update(identityLocations)
      .set({ ownerTeamId: owners.teamId })
      .where(eq(identityLocations.id, locationId))
    // API で作った Location には作成者が管理者として入っているため、重複したらラベル由来に変える
    await db
      .insert(locationAdmins)
      .values({
        id: uniqueName('e2e-label-admin'),
        locationId,
        userId: owners.adminUserId,
        source: 'label',
      })
      .onConflictDoUpdate({
        target: [locationAdmins.locationId, locationAdmins.userId],
        set: { source: 'label' },
      })
  })
}

/**
 * インテグレーションに関する行数を DB から直接数える。
 * 完全削除（deleteAssociatedData=true）で関連データが消えたことの検証に使う。
 */
export async function countIntegrationRows(integrationId: string): Promise<{
  integrations: number
  locations: number
  scanLogs: number
}> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { integrations, identityLocations, scanLogs } = await import('@seiton/db')

  return withDirectDb(async (db) => {
    const [integrationRows, locationRows, scanLogRows] = await Promise.all([
      db.select({ value: count() }).from(integrations).where(eq(integrations.id, integrationId)),
      db
        .select({ value: count() })
        .from(identityLocations)
        .where(eq(identityLocations.integrationId, integrationId)),
      db.select({ value: count() }).from(scanLogs).where(eq(scanLogs.integrationId, integrationId)),
    ])
    return {
      integrations: integrationRows[0]?.value ?? 0,
      locations: locationRows[0]?.value ?? 0,
      scanLogs: scanLogRows[0]?.value ?? 0,
    }
  })
}

/**
 * E2E 組織とは別の組織に、検出データとスキャン履歴を持つ接続を作る。
 * 他組織のデータを操作できないことの検証に使う
 */
export async function seedOtherOrganizationIntegration(): Promise<{ integrationId: string }> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { organizations, services, locationTypes, integrations, identityLocations, scanLogs } =
    await import('@seiton/db')

  const organizationId = uniqueName('e2e-org')
  const serviceId = uniqueName('e2e-svc')
  const typeId = uniqueName('e2e-lt')
  const integrationId = uniqueName('e2e-int')

  await withDirectDb(async (db) => {
    await db.transaction(async (tx) => {
      await tx.insert(organizations).values({
        id: organizationId,
        name: organizationId,
      })
      await tx.insert(services).values({ id: serviceId, organizationId, name: 'Other Org Service' })
      await tx.insert(locationTypes).values({ id: typeId, serviceId, name: 'Repository' })
      await tx.insert(integrations).values({
        id: integrationId,
        organizationId,
        type: 'github',
        status: 'active',
        displayName: 'Other Org GitHub',
        config: {},
      })
      await tx.insert(identityLocations).values({
        id: uniqueName('e2e-loc'),
        organizationId,
        integrationId,
        serviceId,
        typeId,
        identifier: 'OTHER_ORG_SECRET',
        path: 'other-org/repo',
      })
      await tx.insert(scanLogs).values({
        id: uniqueName('e2e-log'),
        organizationId,
        integrationId,
        status: 'success',
        trigger: 'scheduled',
        startedAt: new Date(),
        finishedAt: new Date(),
      })
    })
  })

  return { integrationId }
}

export type OtherOrganization = {
  integrationId: string
  userId: string
  teamId: string
  serviceId: string
  keyTypeId: string
  credentialId: string
  locationId: string
  noteId: string
  templateId: string
  locationTypeId: string
  scanLogId: string
  issueLinkId: string
  invitationId: string
  apiTokenId: string
  leakId: string
}

/**
 * E2E 組織とは別の組織に、画面と API が扱う種類の行を 1 つずつ作る。
 * 名前にはすべて label を含めるので、検索語にして「自分の組織のものだけが返る」ことを確かめられる
 */
export async function seedOtherOrganization(label: string): Promise<OtherOrganization> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const {
    organizations, users, teams, services, credentialKeyTypes, locationTypes,
    integrations, identityCredentials, identityLocations, notes, noteTemplates,
    scanLogs, issueLinks, organizationInvitations, apiTokens, leakFindings,
  } = await import('@seiton/db')

  const organizationId = crypto.randomUUID()
  const ids: OtherOrganization = {
    integrationId: crypto.randomUUID(),
    userId: crypto.randomUUID(),
    teamId: crypto.randomUUID(),
    serviceId: crypto.randomUUID(),
    keyTypeId: crypto.randomUUID(),
    credentialId: crypto.randomUUID(),
    locationId: crypto.randomUUID(),
    noteId: crypto.randomUUID(),
    templateId: crypto.randomUUID(),
    locationTypeId: crypto.randomUUID(),
    scanLogId: crypto.randomUUID(),
    issueLinkId: crypto.randomUUID(),
    invitationId: crypto.randomUUID(),
    apiTokenId: crypto.randomUUID(),
    leakId: crypto.randomUUID(),
  }
  const { serviceId, keyTypeId, integrationId, locationTypeId: typeId } = ids

  await withDirectDb((db) =>
    db.transaction(async (tx) => {
      await tx.insert(organizations).values({ id: organizationId, name: label })
      await tx.insert(users).values({ id: ids.userId, organizationId, email: `${label}@other.example.com`, name: label })
      await tx.insert(teams).values({ id: ids.teamId, organizationId, name: label })
      await tx.insert(services).values({ id: serviceId, organizationId, name: label })
      await tx.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
      await tx.insert(locationTypes).values({ id: typeId, serviceId, name: 'Repository' })
      await tx.insert(integrations).values({
        id: integrationId, organizationId, type: 'github', displayName: label, config: {},
      })
      await tx.insert(identityCredentials).values({ id: ids.credentialId, organizationId, serviceId, keyTypeId, name: label })
      await tx.insert(identityLocations).values({
        id: ids.locationId, organizationId, serviceId, typeId, identifier: label, path: '',
      })
      await tx.insert(notes).values({ id: ids.noteId, organizationId, title: label })
      await tx.insert(noteTemplates).values({ id: ids.templateId, organizationId, name: label, body: label })
      await tx.insert(scanLogs).values({
        id: ids.scanLogId, organizationId, integrationId, status: 'completed', startedAt: new Date(),
      })
      await tx.insert(issueLinks).values({
        id: ids.issueLinkId, organizationId, integrationId, createdBy: ids.userId,
        subjectType: 'location', locationId: ids.locationId, status: 'open', externalContainer: label,
      })
      await tx.insert(organizationInvitations).values({
        id: ids.invitationId, organizationId, email: `${label}-invited@other.example.com`, role: 'member',
      })
      await tx.insert(leakFindings).values({
        id: ids.leakId, organizationId, keyKind: 'aws_access_key', identifier: 'AKIAE2EOTHERORG00000',
        repository: label, path: 'a', pathHash: ids.leakId, line: 1, commitSha: 'a', source: 'gitleaks',
        firstDetectedAt: new Date(), lastDetectedAt: new Date(),
      })
      await tx.insert(apiTokens).values({
        id: ids.apiTokenId, organizationId, userId: ids.userId, name: label,
        tokenHash: ids.apiTokenId, identifierHint: 'xxxx', scope: 'read', expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })
    }),
  )
  return ids
}

/**
 * 進行中（queued）のスキャンログを直接投入する。
 * 「スキャン中は切断できない」等、進行中スキャンがある状態の挙動を E2E で再現するために使う
 */
export async function seedActiveScanLog(integrationId: string): Promise<{ scanLogId: string }> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { scanLogs } = await import('@seiton/db')
  const scanLogId = uniqueName('e2e-log-active')
  await withDirectDb(async (db) => {
    await db.insert(scanLogs).values({
      id: scanLogId,
      organizationId: E2E_ORG.id,
      integrationId,
      status: 'queued',
      trigger: 'manual',
      triggeredBy: E2E_ADMIN_USER.id,
      startedAt: new Date(),
    })
  })
  return { scanLogId }
}

/**
 * scanner worker のスキャン完了を模して integrations の行を直接更新する。
 * E2E では worker を動かさないため、Web 側の完了検知（ポーリング）をこれで駆動する。
 * outcome が 'success' なら lastScannedAt も進め、'failed' なら updatedAt と lastError だけ更新する
 */
export async function simulateScanCompletion(
  integrationId: string,
  outcome: { result: 'success' } | { result: 'failed'; errorMessage: string },
): Promise<void> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { integrations } = await import('@seiton/db')
  const now = new Date()
  await withDirectDb(async (db) => {
    await db
      .update(integrations)
      .set(
        outcome.result === 'success'
          ? { updatedAt: now, lastScannedAt: now, lastError: null, status: 'active' }
          : { updatedAt: now, lastError: outcome.errorMessage, status: 'error' },
      )
      .where(eq(integrations.id, integrationId))
  })
}

/** スキャナが「設置先の API が無効」と判断して Location をアーカイブした状態を、DB へ直接作る */
export async function seedLocationArchivedByDisabledApi(locationId: string): Promise<void> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { identityLocations } = await import('@seiton/db')

  await withDirectDb(async (db) => {
    await db
      .update(identityLocations)
      .set({ archivedAt: new Date(), archivedReason: 'api_disabled' })
      .where(eq(identityLocations.id, locationId))
  })
}

/**
 * 1Password の接続と同期対象のアイテムを直接投入する。同期対象を作るのはスキャナだけのため、画面や API からは用意できない。
 * tagRemoved はタグが外れたアイテム、missing は 1Password で見つからなくなったアイテムを表す
 */
export async function seedOnePasswordIntegration(
  displayName: string,
  targets: {
    title: string
    status: 'pending' | 'approved' | 'dismissed'
    tagRemoved?: boolean
    missing?: boolean
  }[],
): Promise<{ integrationId: string }> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { integrations, onepasswordSyncTargets } = await import('@seiton/db')
  const integrationId = uniqueName('e2e-int')
  const seenAt = new Date()
  const earlier = new Date(seenAt.getTime() - 24 * 60 * 60 * 1000)
  await withDirectDb((db) =>
    db.transaction(async (tx) => {
      await tx.insert(integrations).values({
        id: integrationId,
        organizationId: E2E_ORG.id,
        type: 'onepassword',
        displayName,
        config: { onepasswordSyncTag: 'seiton' },
      })
      if (targets.length === 0) return
      await tx.insert(onepasswordSyncTargets).values(
        targets.map((target, i) => ({
          id: uniqueName(`e2e-target-${i}`),
          organizationId: E2E_ORG.id,
          integrationId,
          vaultId: 'e2e-vault',
          vaultName: 'Production',
          itemId: `e2e-item-${i}`,
          itemTitle: target.title,
          status: target.status,
          lastSeenAt: seenAt,
          lastTaggedAt: target.tagRemoved ? earlier : seenAt,
          missingSince: target.missing ? seenAt : null,
        })),
      )
    }),
  )
  return { integrationId }
}

/** 成功したスキャンの履歴を count 件持つ接続を直接投入する。検出の件数は、新しい順に 1001, 1002, … */
export async function seedIntegrationWithManyScanLogs(
  displayName: string,
  count: number,
): Promise<{ integrationId: string }> {
  const { integrationId } = await seedIntegrationOnly(displayName)
  const { scanLogs } = await import('@seiton/db')
  const now = Date.now()
  await withDirectDb(async (db) => {
    await db.insert(scanLogs).values(
      Array.from({ length: count }, (_, i) => {
        const startedAt = new Date(now - (i + 1) * 60 * 60 * 1000)
        return {
          id: uniqueName(`e2e-log-${i}`),
          organizationId: E2E_ORG.id,
          integrationId,
          status: 'success',
          trigger: 'scheduled',
          locationsFound: 1001 + i,
          startedAt,
          finishedAt: new Date(startedAt.getTime() + 60 * 1000),
        }
      }),
    )
  })
  return { integrationId }
}

/** 接続中の GitHub Issues をすべて切断済みにする。1 組織に 1 つしか接続できないため、投入の前に呼ぶ */
export async function clearIssueIntegration(): Promise<void> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { integrations } = await import('@seiton/db')
  await withDirectDb(async (db) => {
    await db
      .update(integrations)
      .set({ status: 'disconnected' })
      .where(and(
        eq(integrations.organizationId, E2E_ORG.id),
        eq(integrations.type, 'github_issues'),
        ne(integrations.status, 'disconnected'),
      ))
  })
}

/** GitHub Issues の接続を直接投入する。UI からの接続は、サーバーが GitHub に問い合わせるため E2E では行えない */
export async function seedIssueIntegration(displayName: string, repository: string): Promise<{ integrationId: string }> {
  await clearIssueIntegration()
  const { integrations } = await import('@seiton/db')
  const integrationId = uniqueName('e2e-int')
  await withDirectDb(async (db) => {
    await db.insert(integrations).values({
      id: integrationId,
      organizationId: E2E_ORG.id,
      type: 'github_issues',
      displayName,
      config: { appId: '123456', installationId: 78901234, issueRepository: repository },
    })
  })
  return { integrationId }
}

/** 接続の認証情報が保存済みの状態にする。中身を復号する操作には使えない */
export async function seedStoredCredential(integrationId: string, integrationType: string): Promise<void> {
  const { integrationCredentials } = await import('@seiton/credentials-db')
  const client = postgres(E2E_CREDENTIALS_DB_URL, { max: 1 })
  try {
    await drizzle(client).insert(integrationCredentials).values({
      id: uniqueName('e2e-secret'),
      integrationId,
      organizationId: E2E_ORG.id,
      integrationType,
      encryptedPayload: 'e2e-not-decryptable',
    })
  } finally {
    await client.end()
  }
}

/** Issue の作成先を直接書き換える。変更の API は、サーバーが GitHub に問い合わせるため E2E では呼べない */
export async function setIssueRepository(integrationId: string, repository: string): Promise<void> {
  const { integrations } = await import('@seiton/db')
  await withDirectDb(async (db) => {
    await db
      .update(integrations)
      .set({ config: { appId: '123456', installationId: 78901234, issueRepository: repository } })
      .where(eq(integrations.id, integrationId))
  })
}

/** scanner の同期が失敗したときに残す理由を、直接書き込む */
export async function seedIssueSyncError(integrationId: string, lastError: string): Promise<void> {
  const { integrations } = await import('@seiton/db')
  await withDirectDb(async (db) => {
    await db.update(integrations).set({ lastError }).where(eq(integrations.id, integrationId))
  })
}

/** 作成済みの Issue との紐付けを直接投入し、作成の API が返すのと同じ形で返す */
export async function seedIssueLink(params: {
  integrationId: string
  credentialId: string
  repository: string
  number: string
  status?: 'open' | 'closed' | 'unavailable'
  assignee?: string
}) {
  const { status = 'open', assignee = null } = params
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { issueLinks } = await import('@seiton/db')
  const id = uniqueName('e2e-link')
  const url = `https://github.com/${params.repository}/issues/${params.number}`
  await withDirectDb(async (db) => {
    await db.insert(issueLinks).values({
      id,
      organizationId: E2E_ORG.id,
      integrationId: params.integrationId,
      subjectType: 'credential',
      credentialId: params.credentialId,
      status,
      externalAssignee: assignee,
      externalContainer: params.repository,
      externalId: params.number,
      externalUrl: url,
      createdBy: E2E_ADMIN_USER.id,
    })
  })
  return { id, subjectType: 'credential', subjectId: params.credentialId, number: params.number, url, status, assignee }
}

/** 入力の依頼を直接投入する。DM の送信（Slack）は通さない */
export async function seedInputRequest(params: { locationId: string; status: 'waiting' | 'declined' }) {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { inputRequests } = await import('@seiton/db')
  const requestedAt = new Date()
  await withDirectDb(async (db) => {
    const values = { ...params, requestedBy: E2E_ADMIN_USER.id, requestedTo: E2E_MEMBER_USER.id, requestedAt }
    await db
      .insert(inputRequests)
      .values({ ...values, organizationId: E2E_ORG.id })
      .onConflictDoUpdate({ target: inputRequests.locationId, set: values })
  })
  return { ...params, requestedToName: E2E_MEMBER_USER.name, requestedAt }
}

/** 使い捨ての member を DB に作成する。組織から外すテストが、共有のユーザーを消さないようにする */
export async function createMemberUser(): Promise<E2EUser> {
  const name = uniqueName('removed')
  const user = { id: crypto.randomUUID(), email: `${name}@e2e.example.com`, name, role: 'member' } as const
  await withDirectDb(async (db) => {
    const { users } = await import('@seiton/db')
    await db.insert(users).values({ ...user, organizationId: E2E_ORG.id })
  })
  return user
}

/**
 * Task 画面に、いずれかの文字を含むタスクだけを出す。一覧はページに分かれており、
 * ほかのテストのデータが多いと対象が別のページに入るため、全ページを読んでから絞る
 */
export async function showOnlyTasks(page: Page, ...texts: string[]) {
  await page.route('**/api/tasks?*', async (route) => {
    const url = new URL(route.request().url())
    const load = async (pageNumber: number) => {
      url.search = new URLSearchParams([
        ...[...url.searchParams].filter(([key]) => key !== 'page' && key !== 'limit'),
        ['page', String(pageNumber)],
        ['limit', '100'],
      ]).toString()
      return (await route.fetch({ url: url.toString() })).json()
    }
    const body = await load(1)
    for (let next = 2; next <= body.pagination.totalPages; next++) body.tasks.push(...(await load(next)).tasks)
    const tasks = body.tasks.filter((task: unknown) => texts.some((text) => JSON.stringify(task).includes(text)))
    await route.fulfill({
      json: { ...body, tasks, pagination: { page: 1, limit: 50, totalCount: tasks.length, totalPages: 1 } },
    })
  })
}
