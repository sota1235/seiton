import { expect, type APIRequestContext } from '@playwright/test'
import { count, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import type { UserRole } from '@seiton/shared'
import { E2E_ADMIN_USER, E2E_DATABASE_URL, E2E_ORG } from './env'
import type { SessionUser } from './session'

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
export async function seedIntegrationOnly(displayName: string): Promise<{ integrationId: string }> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { integrations } = await import('@seiton/db')
  const integrationId = uniqueName('e2e-int')

  await withDirectDb(async (db) => {
    await db.insert(integrations).values({
      id: integrationId,
      organizationId: E2E_ORG.id,
      type: 'github',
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
        domain: `${organizationId}.example.com`,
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

/**
 * E2E 組織とは別の組織と、その配下のチーム・カスタムサービス・キータイプを DB へ直接投入する。
 *
 * E2E のセッションは E2E 組織に固定のため、他組織のリソースは API では作れない。
 * テナント分離（他組織の ID を指定しても操作・参照できないこと）の検証に使う。
 * 名前は呼び出しごとに一意なので、並列実行でも干渉しない
 */
export async function seedOtherOrganizationFixture(): Promise<{
  organizationId: string
  teamId: string
  teamName: string
  serviceId: string
  serviceName: string
  keyTypeId: string
}> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { organizations, teams, services, credentialKeyTypes } = await import('@seiton/db')

  const organizationId = uniqueName('e2e-other-org')
  const teamId = uniqueName('e2e-other-team')
  const teamName = uniqueName('OtherOrgTeam')
  const serviceId = uniqueName('e2e-other-svc')
  const serviceName = uniqueName('OtherOrgSvc')
  const keyTypeId = uniqueName('e2e-other-kt')

  await withDirectDb(async (db) => {
    // 複数テーブルへの書き込みのため、途中で失敗しても中途半端な行が残らないようにする
    await db.transaction(async (tx) => {
      await tx.insert(organizations).values({
        id: organizationId,
        name: 'E2E Other Organization',
        // organizations.domain は一意制約があるため、呼び出しごとに変える
        domain: `${organizationId}.example.com`,
      })
      await tx.insert(teams).values({ id: teamId, organizationId, name: teamName })
      await tx.insert(services).values({ id: serviceId, organizationId, name: serviceName })
      await tx.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
    })
  })

  return { organizationId, teamId, teamName, serviceId, serviceName, keyTypeId }
}

/**
 * E2E 組織とは別の組織に、未紐付けの Location を 1 件作る。
 * Internal API（slack-app → web）から、他組織の Location を読んだり
 * 登録に使えたりしないことの検証に使う
 */
export async function seedOtherOrganizationLocation(): Promise<{
  organizationId: string
  locationId: string
  identifier: string
}> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { organizations, services, locationTypes, identityLocations } = await import('@seiton/db')

  const organizationId = uniqueName('e2e-other-org')
  const serviceId = uniqueName('e2e-other-svc')
  const typeId = uniqueName('e2e-other-lt')
  const locationId = uniqueName('e2e-other-loc')
  const identifier = uniqueName('OTHER_ORG_SECRET')

  await withDirectDb(async (db) => {
    // 複数テーブルへの書き込みのため、途中で失敗しても中途半端な行が残らないようにする
    await db.transaction(async (tx) => {
      await tx.insert(organizations).values({
        id: organizationId,
        name: 'E2E Other Organization',
        // organizations.domain は一意制約があるため、呼び出しごとに変える
        domain: `${organizationId}.example.com`,
      })
      await tx.insert(services).values({ id: serviceId, organizationId, name: uniqueName('OtherOrgSvc') })
      await tx.insert(locationTypes).values({ id: typeId, serviceId, name: 'Repository' })
      await tx.insert(identityLocations).values({
        id: locationId,
        organizationId,
        serviceId,
        typeId,
        identifier,
        path: 'other-org/repo',
      })
    })
  })

  return { organizationId, locationId, identifier }
}

/**
 * E2E 組織とは別の組織と、そのユーザーを DB へ直接投入する。
 *
 * 管理者の降格のように組織のユーザー構成そのものを変える操作は、共有の E2E 組織で行うと
 * 並列実行中の他のテスト（E2E 管理者のセッションに依存する）を壊すため、専用の組織で確かめる。
 * 返したユーザーは storageStateFor（session.ts）でログイン済みの状態にできる
 */
export async function seedOrganizationWithUsers(roles: readonly UserRole[]): Promise<{
  organizationId: string
  users: SessionUser[]
}> {
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { organizations, users } = await import('@seiton/db')

  const organizationId = uniqueName('e2e-users-org')
  const seeded: SessionUser[] = roles.map((role, index) => {
    const id = uniqueName(`e2e-u${index}`)
    return {
      id,
      organizationId,
      // users.email は全体で一意のため、呼び出しごとに変える
      email: `${id}@${organizationId}.example.com`,
      name: `${role === 'admin' ? 'Admin' : 'Member'} ${index + 1}`,
      role,
    }
  })

  await withDirectDb(async (db) => {
    // 複数テーブルへの書き込みのため、途中で失敗しても中途半端な行が残らないようにする
    await db.transaction(async (tx) => {
      await tx.insert(organizations).values({
        id: organizationId,
        name: 'E2E Users Organization',
        // organizations.domain は一意制約があるため、呼び出しごとに変える
        domain: `${organizationId}.example.com`,
      })
      await tx.insert(users).values(seeded)
    })
  })

  return { organizationId, users: seeded }
}
