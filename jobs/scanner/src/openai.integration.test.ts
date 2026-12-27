import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import {
  db,
  organizations,
  integrations,
  identityCredentials,
  servicePresets,
  resolveServiceKeyType,
  syncManagedInventory,
} from '@seiton/db'
import { createScanLogCollector } from './scan-log-collector'
import type { DiscoveredOpenAIKey, DiscoveredOpenAIProjectKey } from './openai-fetch'

/**
 * OpenAI スキャナの実 DB 統合テスト。外部 I/O（Admin API・credentials DB）だけをモックする。
 * 実行には migration + seed（サービスプリセット）適用済みの DB が必要。
 */

const ADMIN_API_KEY = `sk-admin-${'A'.repeat(40)}wxyz`

const state = vi.hoisted(() => ({
  /** プロジェクト ID → キー。Error を入れると、そのプロジェクトの取得を失敗させる */
  projects: {} as Record<string, unknown[] | Error>,
  adminKeys: [] as unknown[] | Error,
  failProjects: false,
}))

vi.mock('@seiton/credentials-db/reader', () => ({
  readOpenAICredential: async () => ({ type: 'openai', adminApiKey: ADMIN_API_KEY }),
}))

vi.mock('./openai-fetch', () => ({
  fetchProjects: async () => {
    if (state.failProjects) throw new Error('projects unavailable (itest)')
    return Object.keys(state.projects).map((id) => ({ id, name: `name-${id}` }))
  },
  fetchProjectApiKeys: async (_key: string, projectId: string) => {
    const keys = state.projects[projectId]
    if (keys instanceof Error) throw keys
    return keys
  },
  fetchAdminApiKeys: async () => {
    if (state.adminKeys instanceof Error) throw state.adminKeys
    return state.adminKeys
  },
}))

// モック対象の import より後に読み込む
const { scanOpenAIIntegration } = await import('./openai')

function adminKey(keyId: string, overrides: Partial<DiscoveredOpenAIKey> = {}): DiscoveredOpenAIKey {
  return {
    keyId,
    name: keyId,
    hint: `sk-admin-...${keyId.slice(-4)}`,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    expiresAt: null,
    lastUsedAt: null,
    ownerType: 'user',
    ownerId: 'user_1',
    ownerName: 'Owner',
    ...overrides,
  }
}

function projectKey(keyId: string, overrides: Partial<DiscoveredOpenAIProjectKey> = {}): DiscoveredOpenAIProjectKey {
  return {
    ...adminKey(keyId, { hint: `sk-proj-...${keyId.slice(-4)}` }),
    status: 'active',
    ownerProjectAccess: 'active',
    ...overrides,
  }
}

/** 一覧に現れる、seiton に預けたキー自身。伏せ字の見せ方は seiton の導出と違ってもよい */
const SELF = adminKey('key_self', { hint: 'sk-admin...xyz', expiresAt: new Date('2027-06-01T00:00:00Z') })

type Fixture = { organizationId: string; integrationId: string }

async function createIntegrationFixture(): Promise<Fixture> {
  const organizationId = createId()
  const integrationId = createId()
  await db.insert(organizations).values({
    id: organizationId,
    name: `itest-org-${organizationId}`,
    domain: `itest-${organizationId}.example.com`,
  })
  await db.insert(integrations).values({
    id: integrationId,
    organizationId,
    type: 'openai',
    status: 'active',
    displayName: `itest-openai-${integrationId}`,
    config: {},
  })
  return { organizationId, integrationId }
}

function scan(fixture: Fixture, collector = createScanLogCollector()) {
  return scanOpenAIIntegration(fixture.integrationId, fixture.organizationId, collector)
}

async function credentialsByIssuerId(organizationId: string) {
  const rows = await db.query.identityCredentials.findMany({
    where: eq(identityCredentials.organizationId, organizationId),
  })
  return new Map(rows.map((row) => [row.issuerCredentialId, row]))
}

/** スキャンでサービスを有効化してから、既存の Credential を 1 件入れる */
async function insertCredential(
  fixture: Fixture,
  keyTypeName: string,
  values: Partial<typeof identityCredentials.$inferInsert>,
): Promise<string> {
  await scan(fixture)
  const resolved = await resolveServiceKeyType(fixture.organizationId, 'OpenAI', keyTypeName)
  const id = createId()
  await db.insert(identityCredentials).values({
    id,
    organizationId: fixture.organizationId,
    serviceId: resolved!.serviceId,
    keyTypeId: resolved!.keyTypeId,
    enrichmentSource: 'manual',
    ...values,
  })
  return id
}

describe('scanOpenAIIntegration（実 DB）', () => {
  beforeAll(async () => {
    const preset = await db.query.servicePresets.findFirst({ where: eq(servicePresets.integrationType, 'openai') })
    if (!preset) {
      throw new Error('OpenAI のサービスプリセットが見つかりません。pnpm db:seed を実行してから統合テストを実行してください')
    }
  })

  beforeEach(() => {
    state.projects = {}
    state.adminKeys = [SELF]
    state.failProjects = false
  })

  it('プロジェクトのキーと Admin API Key を登録し、再スキャンでは増えも更新もされない', async () => {
    const fixture = await createIntegrationFixture()
    const lastUsedAt = new Date('2026-12-01T00:00:00Z')
    const expiresAt = new Date('2027-01-01T00:00:00Z')
    state.projects = { proj_1: [projectKey('key_0001', { name: 'ci', lastUsedAt, expiresAt })], proj_2: [] }
    state.adminKeys = [SELF, adminKey('key_0002', { name: 'terraform' })]

    const result = await scan(fixture)
    expect(result.credentialsCreated).toBe(2)

    const rows = await credentialsByIssuerId(fixture.organizationId)
    // 預かったキー自身は、管理 Credential に任せて作らない
    expect([...rows.keys()].sort()).toEqual(['key_0001', 'key_0002'])
    expect(rows.get('key_0001')).toMatchObject({
      name: 'ci',
      purpose: 'OpenAI Project API Key: ci',
      identifierHint: 'sk-proj-...0001',
      issuerStatus: 'active',
      issuerScope: 'proj_1',
      issuerExpiresAt: expiresAt,
      lastUsedAt,
      sourceIntegrationId: fixture.integrationId,
      issuerMissingSince: null,
      permissions: { source: 'scanner', details: { projectName: 'name-proj_1', ownerName: 'Owner' } },
    })
    expect(rows.get('key_0002')).toMatchObject({ purpose: 'OpenAI Admin API Key: terraform', issuerStatus: null })

    const second = await scan(fixture)
    expect(second.credentialsCreated).toBe(0)
    expect(second.summary?.map((item) => item.credentialsUpdated)).toEqual([0, 0])
    expect((await credentialsByIssuerId(fixture.organizationId)).size).toBe(2)
  })

  it('状態・有効期限・最終使用日時の変化を反映し、最終使用日時は巻き戻さない', async () => {
    const fixture = await createIntegrationFixture()
    const lastUsedAt = new Date('2026-12-01T00:00:00Z')
    state.projects = { proj_1: [projectKey('key_0001', { lastUsedAt })] }
    await scan(fixture)

    const expiresAt = new Date('2026-12-20T00:00:00Z')
    state.projects = { proj_1: [projectKey('key_0001', { status: 'inactive', expiresAt, lastUsedAt: null })] }
    await scan(fixture)

    const rows = await credentialsByIssuerId(fixture.organizationId)
    expect(rows.get('key_0001')).toMatchObject({
      status: 'active',
      issuerStatus: 'inactive',
      issuerExpiresAt: expiresAt,
      lastUsedAt,
    })
  })

  it('一部のプロジェクトの取得に失敗しても続け、そのプロジェクトのキーは消失扱いにしない', async () => {
    const fixture = await createIntegrationFixture()
    state.projects = { proj_1: [projectKey('key_0001')], proj_2: [projectKey('key_0002')] }
    await scan(fixture)

    state.projects = { proj_1: [], proj_2: new Error('rate limited (itest)') }
    const collector = createScanLogCollector()
    const warn = vi.spyOn(collector, 'warn')
    await scan(fixture, collector)

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('name-proj_2'), expect.anything())
    const rows = await credentialsByIssuerId(fixture.organizationId)
    expect(rows.get('key_0001')!.issuerMissingSince).not.toBeNull()
    expect(rows.get('key_0002')!.issuerMissingSince).toBeNull()
  })

  it('プロジェクト一覧や全プロジェクトのキー取得に失敗した場合は、DB を触らずに中止する', async () => {
    const fixture = await createIntegrationFixture()
    state.projects = { proj_1: [projectKey('key_0001')] }
    await scan(fixture)

    state.projects = { proj_1: new Error('forbidden (itest)') }
    await expect(scan(fixture)).rejects.toThrow('forbidden')
    state.failProjects = true
    await expect(scan(fixture)).rejects.toThrow('projects unavailable')

    const rows = await credentialsByIssuerId(fixture.organizationId)
    expect(rows.get('key_0001')!.issuerMissingSince).toBeNull()
  })

  it('Admin API Key の取得に失敗しても、プロジェクトのキーは同期し、消失を記録しない', async () => {
    const fixture = await createIntegrationFixture()
    state.adminKeys = [SELF, adminKey('key_0002')]
    await scan(fixture)

    state.adminKeys = new Error('forbidden (itest)')
    state.projects = { proj_1: [projectKey('key_0001')] }
    const result = await scan(fixture)

    expect(result.credentialsCreated).toBe(1)
    const rows = await credentialsByIssuerId(fixture.organizationId)
    expect(rows.get('key_0002')!.issuerMissingSince).toBeNull()
  })

  it('預かったキー自身を一覧から特定できない回は、Admin API Key を新規作成しない', async () => {
    const fixture = await createIntegrationFixture()
    state.adminKeys = [adminKey('key_self', { hint: 'sk-admin-***' }), adminKey('key_0002')]

    const collector = createScanLogCollector()
    const warn = vi.spyOn(collector, 'warn')
    const result = await scan(fixture, collector)

    expect(result.credentialsCreated).toBe(0)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('特定できなかった'))
  })

  it('一覧に預かったキー自身が居ない回は、登録済みの Admin API Key を消失扱いにしない', async () => {
    const fixture = await createIntegrationFixture()
    state.adminKeys = [SELF, adminKey('key_0002')]
    await scan(fixture)

    state.adminKeys = []
    await scan(fixture)
    let rows = await credentialsByIssuerId(fixture.organizationId)
    expect(rows.get('key_0002')!.issuerMissingSince).toBeNull()

    state.adminKeys = [SELF]
    await scan(fixture)
    rows = await credentialsByIssuerId(fixture.organizationId)
    expect(rows.get('key_0002')!.issuerMissingSince).not.toBeNull()
  })

  it('同じ組織の 2 つのインテグレーションが並行してスキャンしても、キーを二重登録しない', async () => {
    const fixture = await createIntegrationFixture()
    const secondId = createId()
    await db.insert(integrations).values({
      id: secondId,
      organizationId: fixture.organizationId,
      type: 'openai',
      status: 'active',
      displayName: `itest-openai-${secondId}`,
      config: {},
    })
    await scan(fixture)

    state.projects = { proj_1: Array.from({ length: 20 }, (_, i) => projectKey(`key_${1000 + i}`)) }
    await Promise.all([scan(fixture), scan({ ...fixture, integrationId: secondId })])

    const rows = await db.query.identityCredentials.findMany({
      where: eq(identityCredentials.organizationId, fixture.organizationId),
    })
    expect(rows).toHaveLength(20)
  })

  it('スキャンで登録済みのキーを預けると、その行を管理 Credential にする', async () => {
    const fixture = await createIntegrationFixture()
    // 発行直後のキーを、seiton に預ける前にスキャンが登録した状態
    state.adminKeys = [SELF, adminKey('key_new', { hint: 'sk-admin...def' })]
    await scan(fixture)
    const scanned = (await credentialsByIssuerId(fixture.organizationId)).get('key_new')!

    const params = {
      organizationId: fixture.organizationId,
      integrationId: fixture.integrationId,
      integrationType: 'openai',
      integrationDisplayName: 'OpenAI',
      identifierHint: 'sk-admin-...cdef',
      actor: { actorType: 'system', actorId: null } as const,
    }
    expect(await syncManagedInventory(params)).toMatchObject({ outcome: 'adopted', credentialId: scanned.id })
    // 同じキーの再同期を、差し替えと誤認しない
    expect(await syncManagedInventory(params)).toMatchObject({ outcome: 'repaired', credentialId: scanned.id })
  })

  it('預かったキーの管理 Credential に、発行元の ID と有効期限を反映する', async () => {
    const fixture = await createIntegrationFixture()
    const managedId = await insertCredential(fixture, 'Admin API Key', {
      identifierHint: 'sk-admin-...wxyz',
      managedIntegrationId: fixture.integrationId,
    })

    const result = await scan(fixture)

    expect(result.credentialsCreated).toBe(0)
    const rows = await credentialsByIssuerId(fixture.organizationId)
    expect(rows.size).toBe(1)
    expect(rows.get('key_self')).toMatchObject({
      id: managedId,
      identifierHint: 'sk-admin-...wxyz',
      issuerExpiresAt: SELF.expiresAt,
      managedIntegrationId: fixture.integrationId,
      sourceIntegrationId: null,
    })
  })

  it('手動登録済みの行は 1 つのキーだけが引き取り、手入力の内容を上書きしない', async () => {
    const fixture = await createIntegrationFixture()
    const permissions = { source: 'manual', freeText: '請求バッチ用' }
    const manualId = await insertCredential(fixture, 'Project API Key', {
      purpose: '手動登録した CI 用キー',
      identifierHint: 'sk-...wxyz',
      permissions,
    })

    // 伏せ字の後の見え方が同じ 2 つのキー
    state.projects = {
      proj_1: [projectKey('key_0001', { hint: 'sk-proj-...wxyz' }), projectKey('key_0002', { hint: 'sk-proj-...wxyz' })],
    }
    const result = await scan(fixture)

    expect(result.credentialsCreated).toBe(1)
    const rows = await credentialsByIssuerId(fixture.organizationId)
    expect(rows.size).toBe(2)
    expect(rows.get('key_0001')).toMatchObject({ id: manualId, purpose: '手動登録した CI 用キー', permissions })
  })
})
