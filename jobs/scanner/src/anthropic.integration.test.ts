import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import {
  db,
  organizations,
  integrations,
  identityCredentials,
  servicePresets,
  resolveServiceKeyType,
} from '@seiton/db'
import { createScanLogCollector } from './scan-log-collector'
import type { DiscoveredAnthropicApiKey } from './anthropic-fetch'

/**
 * Anthropic スキャナの実 DB 統合テスト。
 *
 * 外部 I/O（Admin API・credentials DB）だけをモックし、Credential の作成・引き取りと
 * 「状態が取れる」クラスの同期（issuer_status / issuer_credential_id / 消失）を
 * 実 PostgreSQL に対して検証する。実行には migration + seed（サービスプリセット）適用済みの DB が必要。
 */

const state = vi.hoisted(() => ({
  keys: [] as Array<{
    apiKeyId: string
    name: string | null
    partialKeyHint: string | null
    status: string | null
    workspaceId: string | null
  }>,
  /** API キー一覧の取得自体を失敗させる */
  failListing: false,
  /** null = ワークスペース一覧の取得失敗 */
  workspaceNames: null as Map<string, string> | null,
}))

vi.mock('@seiton/credentials-db/reader', () => ({
  readAnthropicCredential: async () => ({ type: 'anthropic', adminApiKey: 'sk-ant-admin01-itest' }),
}))

vi.mock('./anthropic-fetch', () => ({
  fetchOrganizationApiKeys: async (): Promise<DiscoveredAnthropicApiKey[]> => {
    if (state.failListing) throw new Error('api_keys unavailable (itest)')
    return state.keys.map((key) => ({ ...key, createdAt: null, createdByUserId: null }))
  },
  fetchWorkspaceNames: async () => (state.workspaceNames ? new Map(state.workspaceNames) : null),
}))

// モック対象の import より後に読み込む
const { scanAnthropicIntegration } = await import('./anthropic')

async function createIntegrationFixture(): Promise<{ organizationId: string; integrationId: string }> {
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
    type: 'anthropic',
    status: 'active',
    displayName: `itest-anthropic-${integrationId}`,
    config: {},
  })
  return { organizationId, integrationId }
}

function scan(fixture: { organizationId: string; integrationId: string }) {
  return scanAnthropicIntegration(fixture.integrationId, fixture.organizationId, createScanLogCollector())
}

function listCredentials(organizationId: string) {
  return db.query.identityCredentials.findMany({
    where: eq(identityCredentials.organizationId, organizationId),
    orderBy: identityCredentials.issuerCredentialId,
  })
}

const KEY_1 = { apiKeyId: 'apikey_01', name: 'ci', partialKeyHint: 'sk-ant-api03-R2D...igAA', status: 'active', workspaceId: 'wrkspc_01' }
const KEY_2 = { apiKeyId: 'apikey_02', name: 'batch', partialKeyHint: 'sk-ant-api03-XYZ...ABCD', status: 'active', workspaceId: null }

describe('scanAnthropicIntegration（実 DB）', () => {
  beforeAll(async () => {
    const preset = await db.query.servicePresets.findFirst({
      where: eq(servicePresets.integrationType, 'anthropic'),
    })
    if (!preset) {
      throw new Error(
        'Claude のサービスプリセット（integrationType=anthropic）が見つかりません。pnpm db:seed を実行してから統合テストを実行してください',
      )
    }
  })

  beforeEach(() => {
    state.keys = []
    state.failListing = false
    state.workspaceNames = new Map([['wrkspc_01', 'Production']])
  })

  it('API キーを Credential として作成し、発行元の状態・ID・検出元を同期する', async () => {
    const fixture = await createIntegrationFixture()
    state.keys = [KEY_1, KEY_2]

    const result = await scan(fixture)
    expect(result.credentialsCreated).toBe(2)

    const rows = await listCredentials(fixture.organizationId)
    expect(rows).toHaveLength(2)
    const first = rows.find((r) => r.issuerCredentialId === 'apikey_01')!
    expect(first).toMatchObject({
      identifierHint: 'sk-ant-api03-R2D...igAA',
      purpose: 'Claude API Key: ci',
      enrichmentSource: 'scanner',
      status: 'active',
      issuerStatus: 'active',
      sourceIntegrationId: fixture.integrationId,
      issuerMissingSince: null,
      configUrl: 'https://console.anthropic.com/settings/keys',
    })
    expect(first.issuerSyncedAt).not.toBeNull()
    expect((first.permissions as { details: { workspaceName: string | null } }).details.workspaceName).toBe('Production')

    // 再スキャンでは作成も更新もされず（jsonb のキー順の違いを差分とみなさない）、行数も変わらない
    const second = await scan(fixture)
    expect(second.credentialsCreated).toBe(0)
    expect(second.summary?.[0]?.credentialsUpdated).toBe(0)
    expect(await listCredentials(fixture.organizationId)).toHaveLength(2)

    // ワークスペース一覧の取得に失敗した回は既存の名前を維持し、更新扱いにしない
    state.workspaceNames = null
    const third = await scan(fixture)
    expect(third.summary?.[0]?.credentialsUpdated).toBe(0)
    const rows2 = await listCredentials(fixture.organizationId)
    const first2 = rows2.find((r) => r.issuerCredentialId === 'apikey_01')!
    expect((first2.permissions as { details: { workspaceName: string | null } }).details.workspaceName).toBe('Production')
  })

  it('発行元で無効化 → 有効化を issuer_status に反映し、台帳の status は変えない', async () => {
    const fixture = await createIntegrationFixture()
    state.keys = [KEY_1]
    await scan(fixture)

    state.keys = [{ ...KEY_1, status: 'inactive' }]
    await scan(fixture)
    let [row] = await listCredentials(fixture.organizationId)
    expect(row!.issuerStatus).toBe('inactive')
    expect(row!.status).toBe('active')
    expect((row!.permissions as { details: { status: string } }).details.status).toBe('inactive')

    state.keys = [{ ...KEY_1, status: 'active' }]
    await scan(fixture)
    ;[row] = await listCredentials(fixture.organizationId)
    expect(row!.issuerStatus).toBe('active')
  })

  it('一覧から消えたキーには消失時刻が付き、再検出でクリアされる', async () => {
    const fixture = await createIntegrationFixture()
    state.keys = [KEY_1, KEY_2]
    await scan(fixture)

    state.keys = [KEY_1]
    await scan(fixture)
    let rows = await listCredentials(fixture.organizationId)
    expect(rows.find((r) => r.issuerCredentialId === 'apikey_02')?.issuerMissingSince).not.toBeNull()
    expect(rows.find((r) => r.issuerCredentialId === 'apikey_01')?.issuerMissingSince).toBeNull()

    state.keys = [KEY_1, KEY_2]
    await scan(fixture)
    rows = await listCredentials(fixture.organizationId)
    expect(rows.find((r) => r.issuerCredentialId === 'apikey_02')?.issuerMissingSince).toBeNull()
  })

  it('同じ部分ヒントで手動登録済みの行（発行元 ID 未設定）は二重登録せず引き取る', async () => {
    const fixture = await createIntegrationFixture()
    // 初回スキャンで Claude サービスが有効化され、キータイプを解決できるようになる
    await scan(fixture)
    const resolved = await resolveServiceKeyType(fixture.organizationId, 'Claude', 'API Key')
    expect(resolved).not.toBeNull()

    const manualId = createId()
    await db.insert(identityCredentials).values({
      id: manualId,
      organizationId: fixture.organizationId,
      serviceId: resolved!.serviceId,
      keyTypeId: resolved!.keyTypeId,
      purpose: '手動登録した CI 用キー',
      identifierHint: KEY_1.partialKeyHint,
      enrichmentSource: 'manual',
      permissions: { source: 'manual', freeText: '請求バッチ用（読み取りのみ）' },
    })

    state.keys = [KEY_1]
    const result = await scan(fixture)

    expect(result.credentialsCreated).toBe(0)
    const rows = await listCredentials(fixture.organizationId)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: manualId,
      purpose: '手動登録した CI 用キー',
      issuerCredentialId: 'apikey_01',
      issuerStatus: 'active',
      sourceIntegrationId: fixture.integrationId,
      // 人間が書いた permissions はスキャンの詳細で上書きされない
      permissions: { source: 'manual', freeText: '請求バッチ用（読み取りのみ）' },
    })
  })

  it('API キー一覧の取得に失敗した場合は DB を触らずに中止する', async () => {
    const fixture = await createIntegrationFixture()
    state.keys = [KEY_1]
    await scan(fixture)

    state.failListing = true
    await expect(scan(fixture)).rejects.toThrow('api_keys unavailable')

    const [row] = await listCredentials(fixture.organizationId)
    expect(row!.issuerMissingSince).toBeNull()
    expect(row!.issuerStatus).toBe('active')
  })

  it('セルフインベントリの管理行（Admin API Key）は列挙対象外で、スキャンで消失扱いにならない', async () => {
    const fixture = await createIntegrationFixture()
    await scan(fixture)
    const adminKeyType = await resolveServiceKeyType(fixture.organizationId, 'Claude', 'Admin API Key')
    expect(adminKeyType).not.toBeNull()

    // 別キータイプの行は同期対象（keyTypeId で絞る）に含まれない
    const managedId = createId()
    await db.insert(identityCredentials).values({
      id: managedId,
      organizationId: fixture.organizationId,
      serviceId: adminKeyType!.serviceId,
      keyTypeId: adminKeyType!.keyTypeId,
      purpose: 'seiton の Claude 連携（自動スキャン）に使用',
      identifierHint: 'sk-ant-admin01-abc...wxyz',
      enrichmentSource: 'manual',
      managedIntegrationId: fixture.integrationId,
      sourceIntegrationId: fixture.integrationId,
    })

    state.keys = [KEY_1]
    await scan(fixture)

    const managed = await db.query.identityCredentials.findFirst({
      where: and(eq(identityCredentials.id, managedId), eq(identityCredentials.organizationId, fixture.organizationId)),
    })
    expect(managed?.issuerMissingSince).toBeNull()
    expect(managed?.issuerStatus).toBeNull()
  })
})
