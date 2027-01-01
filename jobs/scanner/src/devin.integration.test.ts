import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import { db, organizations, integrations, identityCredentials, identityLocations, autoActivateForIntegration, resolveServiceKeyType } from '@seiton/db'
import { createScanLogCollector } from './scan-log-collector'
import type { DevinServiceUser, DiscoveredDevinApiKey } from './devin-fetch'

/**
 * Devin スキャナの実 DB 統合テスト。
 *
 * 外部 I/O（Devin API・credentials DB）だけをモックし、Secrets の Location と
 * service user のキーの登録・状態の同期・部分失敗時の保護を実 PostgreSQL に対して検証する。
 * 実行には migration + seed（サービスプリセット）適用済みの DB が必要。
 */

const state = vi.hoisted(() => ({
  scope: null as string | null,
  /** 組織 ID → シークレット名（`ID=名前` で ID を指定できる）。null は取得失敗 */
  secrets: {} as Record<string, string[] | null>,
  serviceUsers: [] as DevinServiceUser[],
  failServiceUsers: false,
  /** service user ID → キー。Error は取得失敗 */
  keys: {} as Record<string, DiscoveredDevinApiKey[] | Error>,
  /** Error は自身の特定に失敗 */
  self: null as string | null | Error,
}))

vi.mock('@seiton/credentials-db/reader', () => ({
  readDevinCredential: async () => ({ type: 'devin', apiKey: 'cog_itest', organizationId: state.scope }),
}))

vi.mock('./devin-fetch', () => ({
  fetchOrganizations: async () =>
    Object.keys(state.secrets).map((organizationId) => ({ organizationId, name: `name-${organizationId}` })),
  fetchOrganizationSecrets: async (_key: string, organizationId: string) => {
    const names = state.secrets[organizationId]
    if (!names) throw new Error(`secrets unavailable: ${organizationId}`)
    return names.map((entry) => {
      const [id, renamed] = entry.split('=')
      const secretId = `id-${id}`
      return { organizationId, secretId, name: renamed ?? id, rawMetadata: { secretId } }
    })
  },
  fetchServiceUsers: async () => {
    if (state.failServiceUsers) throw new Error('forbidden')
    return state.serviceUsers
  },
  fetchServiceUserApiKeys: async (_key: string, user: DevinServiceUser) => {
    const keys = state.keys[user.serviceUserId] ?? []
    if (keys instanceof Error) throw keys
    return keys
  },
  fetchSelfServiceUserId: async () => {
    if (state.self instanceof Error) throw state.self
    return state.self
  },
}))

// モック対象の import より後に読み込む
const { scanDevinIntegration } = await import('./devin')

type Fixture = { organizationId: string; integrationId: string }

async function createFixture(): Promise<Fixture> {
  const organizationId = createId()
  const integrationId = createId()
  await db.insert(organizations).values({
    id: organizationId,
    name: `itest-org-${organizationId}`,
  })
  await db.insert(integrations).values({
    id: integrationId,
    organizationId,
    type: 'devin',
    status: 'active',
    displayName: 'itest-devin',
    config: {},
  })
  return { organizationId, integrationId }
}

async function scan(fixture: Fixture) {
  const collector = createScanLogCollector()
  const result = await scanDevinIntegration(fixture.integrationId, fixture.organizationId, collector)
  return { result, partial: collector.hasWarnings() }
}

function user(serviceUserId: string, overrides: Partial<DevinServiceUser> = {}): DevinServiceUser {
  return { serviceUserId, name: serviceUserId.toUpperCase(), expiresAt: null, deletedAt: null, roles: [], ...overrides }
}

function key(apiKeyId: string, overrides: Partial<DiscoveredDevinApiKey> = {}): DiscoveredDevinApiKey {
  return {
    apiKeyId,
    name: `name-${apiKeyId}`,
    status: 'active',
    createdAt: null,
    expiresAt: null,
    lastUsedAt: null,
    ...overrides,
  }
}

async function credentials(fixture: Fixture) {
  const rows = await db.query.identityCredentials.findMany({
    where: eq(identityCredentials.organizationId, fixture.organizationId),
  })
  return new Map(rows.map((row) => [row.issuerCredentialId, row]))
}

/** シークレット名 → アーカイブ済みか */
async function locations(fixture: Fixture) {
  const rows = await db.query.identityLocations.findMany({
    where: eq(identityLocations.integrationId, fixture.integrationId),
  })
  return Object.fromEntries(rows.map((row) => [row.path, row.archivedAt !== null]))
}

async function locationNames(fixture: Fixture) {
  const rows = await db.query.identityLocations.findMany({
    where: eq(identityLocations.integrationId, fixture.integrationId),
  })
  return rows.map((row) => row.name).sort()
}

beforeEach(() => {
  Object.assign(state, { scope: null, secrets: { 'org-0': [] }, serviceUsers: [], failServiceUsers: false, keys: {}, self: null })
})

describe('scanDevinIntegration', () => {
  it('組織を指定した接続では Secrets だけを取り込み、消えたものをアーカイブする', async () => {
    const fixture = await createFixture()
    state.scope = 'org-1'
    state.secrets = { 'org-1': ['A', 'B'] }
    // 呼ばれたら警告が付く
    state.failServiceUsers = true

    const first = await scan(fixture)
    expect(first).toMatchObject({ partial: false, result: { found: 2, created: 2 } })
    expect(first.result.summary?.map((s) => s.resource)).toEqual(['devin_secrets'])

    state.secrets = { 'org-1': ['A'] }
    expect((await scan(fixture)).result).toMatchObject({ updated: 1, deleted: 1 })
    expect(await locations(fixture)).toEqual({ 'org-1/A': false, 'org-1/B': true })
    // 組織名は取得していない
    expect(await locationNames(fixture)).toEqual(['Secret: A', 'Secret: B'])
    expect((await credentials(fixture)).size).toBe(0)
  })

  it('組織を指定した接続で Secrets を取得できなければ失敗し、既存の Location を残す', async () => {
    const fixture = await createFixture()
    state.scope = 'org-1'
    state.secrets = { 'org-1': ['A'] }
    await scan(fixture)

    state.secrets = { 'org-1': null }
    await expect(scan(fixture)).rejects.toThrow('secrets unavailable')
    expect(await locations(fixture)).toEqual({ 'org-1/A': false })
  })

  it('一部の組織の取得に失敗しても、その組織の Location はアーカイブしない', async () => {
    const fixture = await createFixture()
    // _ は LIKE のワイルドカード。org_1 の失敗が orgX1 を巻き込まないことも確かめる
    state.secrets = { org_1: ['A'], orgX1: ['B', 'C'] }
    await scan(fixture)

    state.secrets = { org_1: null, orgX1: ['B'] }
    expect((await scan(fixture)).partial).toBe(true)
    expect(await locations(fixture)).toEqual({ 'org_1/A': false, 'orgX1/B': false, 'orgX1/C': true })
  })

  it('Enterprise 全体では有効な API キーを登録し、自身のキーと使えないキーは登録しない', async () => {
    const fixture = await createFixture()
    state.serviceUsers = [user('ci'), user('seiton')]
    state.self = 'seiton'
    const expiresAt = new Date('2099-01-01T00:00:00Z')
    const lastUsedAt = new Date('2026-05-01T00:00:00Z')
    state.keys = {
      ci: [key('k1', { expiresAt, lastUsedAt }), key('k-revoked', { status: 'revoked' }), key('k-expired', { status: 'expired' })],
      seiton: [key('k-self')],
    }

    const { result, partial } = await scan(fixture)

    expect(partial).toBe(false)
    expect(result.credentialsCreated).toBe(1)
    const rows = await credentials(fixture)
    expect([...rows.keys()]).toEqual(['k1'])
    expect(rows.get('k1')).toMatchObject({
      name: 'CI: name-k1',
      identifierHint: 'k1',
      issuerStatus: 'active',
      issuerExpiresAt: expiresAt,
      lastUsedAt,
      sourceIntegrationId: fixture.integrationId,
      issuerScope: 'ci',
    })
  })

  it('登録済みのキーは失効・消失を同期し、変化がなければ更新件数に数えない', async () => {
    const fixture = await createFixture()
    state.serviceUsers = [user('ci')]
    state.keys = { ci: [key('k1'), key('k2')] }
    await scan(fixture)
    expect((await scan(fixture)).result.credentialsUpdated).toBe(0)

    state.keys = { ci: [key('k1', { status: 'revoked' })] }
    await scan(fixture)

    const rows = await credentials(fixture)
    expect(rows.get('k1')).toMatchObject({ issuerStatus: 'revoked', issuerMissingSince: null })
    expect(rows.get('k2')!.issuerMissingSince).not.toBeNull()
  })

  it('キーを取得できなかった service user の Credential は、消失と判定しない', async () => {
    const fixture = await createFixture()
    state.serviceUsers = [user('a'), user('b')]
    state.keys = { a: [key('ka')], b: [key('kb')] }
    await scan(fixture)

    state.keys = { a: new Error('rate limited'), b: [] }
    expect((await scan(fixture)).partial).toBe(true)

    const rows = await credentials(fixture)
    expect(rows.get('ka')!.issuerMissingSince).toBeNull()
    expect(rows.get('kb')!.issuerMissingSince).not.toBeNull()
  })

  it('削除済みの service user のキーが 404 になったら、消失として扱う', async () => {
    const fixture = await createFixture()
    state.serviceUsers = [user('a')]
    state.keys = { a: [key('ka')] }
    await scan(fixture)

    state.serviceUsers = [user('a', { deletedAt: new Date() })]
    state.keys = { a: Object.assign(new Error('not found'), { status: 404 }) }
    expect((await scan(fixture)).partial).toBe(false)
    expect((await credentials(fixture)).get('ka')!.issuerMissingSince).not.toBeNull()
  })

  it('service user の一覧を取得できなくても Secrets は取り込み、既存のキーを消失と判定しない', async () => {
    const fixture = await createFixture()
    state.secrets = { 'org-1': ['A'] }
    state.serviceUsers = [user('ci')]
    state.keys = { ci: [key('k1')] }
    await scan(fixture)

    state.failServiceUsers = true
    expect((await scan(fixture)).partial).toBe(true)
    expect((await credentials(fixture)).get('k1')!.issuerMissingSince).toBeNull()
    expect(await locations(fixture)).toEqual({ 'org-1/A': false })
  })

  it('自身を特定できない回は新しいキーを登録せず、登録済みのキーの同期は続ける', async () => {
    const fixture = await createFixture()
    state.serviceUsers = [user('ci')]
    state.keys = { ci: [key('k1')] }
    await scan(fixture)

    state.self = new Error('unavailable')
    state.keys = { ci: [key('k1', { status: 'expired' }), key('k-new')] }
    expect((await scan(fixture)).partial).toBe(true)

    const rows = await credentials(fixture)
    expect([...rows.keys()]).toEqual(['k1'])
    expect(rows.get('k1')!.issuerStatus).toBe('expired')
  })

  it('シークレットの名前が変わっても、同じ Location を使い続ける', async () => {
    const fixture = await createFixture()
    state.secrets = { 'org-1': ['A'] }
    await scan(fixture)

    state.secrets = { 'org-1': ['A=B'] }
    expect((await scan(fixture)).result).toMatchObject({ created: 0, updated: 1, deleted: 0 })
    expect(await locations(fixture)).toEqual({ 'org-1/B': false })
    expect(await locationNames(fixture)).toEqual(['Secret: name-org-1 / B'])
  })

  it('組織が 1 つも見えなければ、既存の Location を残して一部失敗にする', async () => {
    const fixture = await createFixture()
    state.secrets = { 'org-1': ['A'] }
    await scan(fixture)

    state.secrets = {}
    expect((await scan(fixture)).partial).toBe(true)
    expect(await locations(fixture)).toEqual({ 'org-1/A': false })

    state.failServiceUsers = true
    await expect(scan(fixture)).rejects.toThrow('どちらも取得できませんでした')
  })

  it('スキャン範囲を 1 つの組織に変えたら API キーの同期をやめ、戻したら再開する', async () => {
    const fixture = await createFixture()
    state.serviceUsers = [user('ci')]
    state.keys = { ci: [key('k1')] }
    await scan(fixture)

    state.scope = 'org-0'
    await scan(fixture)
    expect((await credentials(fixture)).get('k1')).toMatchObject({ sourceIntegrationId: null, issuerMissingSince: null })

    state.scope = null
    expect((await scan(fixture)).result.credentialsCreated).toBe(0)
    expect((await credentials(fixture)).get('k1')!.sourceIntegrationId).toBe(fixture.integrationId)
  })

  it('キーを差し替えた後も、以前預かっていたキーを新しく登録しない', async () => {
    const fixture = await createFixture()
    await autoActivateForIntegration(fixture.organizationId, 'devin', { actorType: 'system', actorId: null })
    const keyType = await resolveServiceKeyType(fixture.organizationId, 'Devin', 'Service User API Key')
    const managedId = createId()
    await db.insert(identityCredentials).values({
      id: managedId,
      organizationId: fixture.organizationId,
      serviceId: keyType!.serviceId,
      keyTypeId: keyType!.keyTypeId,
      identifierHint: 'fingerprint',
      managedIntegrationId: fixture.integrationId,
    })
    state.serviceUsers = [user('old'), user('new')]
    state.self = 'old'
    state.keys = { old: [key('k-old')], new: [] }
    await scan(fixture)

    // 差し替えると、以前の管理 Credential は解放されて残る
    await db.update(identityCredentials).set({ managedIntegrationId: null }).where(eq(identityCredentials.id, managedId))
    state.self = 'new'
    state.keys = { old: [key('k-old')], new: [key('k-new')] }
    expect((await scan(fixture)).result.credentialsCreated).toBe(0)
  })

  it('Secrets も API キーも取得できなければ失敗させる', async () => {
    const fixture = await createFixture()
    state.secrets = { 'org-1': null }
    state.failServiceUsers = true
    await expect(scan(fixture)).rejects.toThrow('どちらも取得できませんでした')
  })
})
