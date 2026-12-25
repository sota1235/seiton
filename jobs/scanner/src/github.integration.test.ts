import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import { db, organizations, integrations, identityLocations, identityCredentials, servicePresets } from '@seiton/db'
import { createScanLogCollector } from './scan-log-collector'

/**
 * GitHub スキャナの実 DB 統合テスト。
 *
 * 外部 I/O（GitHub API・credentials DB）だけをモックし、reconcile（作成・更新・
 * soft-delete）と失敗時の中止は実 PostgreSQL に対して検証する。単体テスト
 * （github.test.ts）は DB もモックしているため、「実際に何が書かれるか」はここで担保する。
 * 実行には migration + seed（サービスプリセット）適用済みの DB が必要。
 */

const state = vi.hoisted(() => ({
  /** Organization Secret の名前 */
  orgSecrets: [] as string[],
  /** Organization Secret の一覧取得を失敗させる */
  failOrgSecrets: false,
  /** GET /installation/repositories が返すリポジトリ */
  repos: [] as { name: string; full_name: string }[],
  /** リポジトリ一覧の取得自体を失敗させる */
  failListing: false,
  /** full_name -> リポジトリシークレット名。未登録のリポジトリは 0 件 */
  repoSecrets: new Map<string, string[]>(),
  /** シークレット取得を失敗させるリポジトリ（full_name） */
  failRepos: new Set<string>(),
  /** full_name -> Deploy Key の id。未登録のリポジトリは 0 件 */
  deployKeys: new Map<string, number[]>(),
  /** Deploy Key 取得を失敗させるリポジトリ（full_name） */
  failDeployKeyRepos: new Set<string>(),
}))

vi.mock('@seiton/credentials-db/reader', async () => {
  // createOctokit が実際にパースできる鍵を返す（値はテスト専用に生成した使い捨て）
  const { generateKeyPairSync } = await import('node:crypto')
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()
  return {
    readGitHubCredential: async () => ({
      appId: '12345',
      privateKey: pem,
      installationId: 999,
      method: 'private_key' as const,
    }),
  }
})

vi.mock('@octokit/app', () => ({
  // クラスモックのため通常の function コンストラクタを使う（CLAUDE.md のモック指針）
  App: function App() {
    return {
      getInstallationOctokit: async () => ({
        request: async (route: string) => {
          if (route === 'GET /app/installations/{installation_id}') {
            return { data: { account: { login: 'test-org' } } }
          }
          if (route === 'GET /installation/repositories') {
            if (state.failListing) {
              throw new Error('installation repositories unavailable (itest)')
            }
            return { data: { repositories: state.repos } }
          }
          throw new Error(`Unexpected request in integration test: ${route}`)
        },
      }),
    }
  },
}))

vi.mock('./github-fetch', () => ({
  fetchOrgSecrets: async (_octokit: unknown, orgName: string) => {
    if (state.failOrgSecrets) {
      return { secrets: [], failed: true }
    }
    return {
      secrets: state.orgSecrets.map((name) => ({
        name,
        path: orgName,
        locationType: 'github_org_secret',
        rawMetadata: {},
      })),
      failed: false,
    }
  },
  fetchRepoSecrets: async (
    _octokit: unknown,
    _orgName: string,
    repo: { full_name: string },
    _collector: unknown,
    failedRepoPaths?: Set<string>,
  ) => {
    if (state.failRepos.has(repo.full_name)) {
      failedRepoPaths?.add(repo.full_name)
      return []
    }
    return (state.repoSecrets.get(repo.full_name) ?? []).map((name) => ({
      name,
      path: repo.full_name,
      locationType: 'github_repo_secret',
      rawMetadata: {},
    }))
  },
  fetchEnvSecrets: async () => [],
  fetchDeployKeys: async (
    _octokit: unknown,
    _orgName: string,
    repo: { full_name: string },
    _collector: unknown,
    failedRepoPaths?: Set<string>,
  ) => {
    if (state.failDeployKeyRepos.has(repo.full_name)) {
      failedRepoPaths?.add(repo.full_name)
      return []
    }
    return (state.deployKeys.get(repo.full_name) ?? []).map((id) => ({
      keyTitle: `deploy-key-${id}`,
      repoPath: repo.full_name,
      rawMetadata: { id, title: `deploy-key-${id}`, read_only: true },
    }))
  },
}))

// モック対象の import より後に読み込む
const { scanGitHubIntegration } = await import('./github')

async function createIntegrationFixture(): Promise<{
  organizationId: string
  integrationId: string
}> {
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
    type: 'github',
    status: 'active',
    displayName: `itest-github-${integrationId}`,
    config: {},
  })
  return { organizationId, integrationId }
}

async function listLocations(integrationId: string) {
  return db.query.identityLocations.findMany({
    where: eq(identityLocations.integrationId, integrationId),
    orderBy: identityLocations.identifier,
  })
}

function scan(fixture: { organizationId: string; integrationId: string }) {
  return scanGitHubIntegration(
    fixture.integrationId,
    fixture.organizationId,
    createScanLogCollector(),
  )
}

describe('scanGitHubIntegration（実 DB）', () => {
  beforeAll(async () => {
    const preset = await db.query.servicePresets.findFirst({
      where: eq(servicePresets.integrationType, 'github'),
    })
    if (!preset) {
      throw new Error(
        'GitHub のサービスプリセットが見つかりません。pnpm db:seed を実行してから統合テストを実行してください',
      )
    }
  })

  beforeEach(() => {
    state.orgSecrets = []
    state.failOrgSecrets = false
    state.repos = []
    state.failListing = false
    state.repoSecrets.clear()
    state.failRepos.clear()
    state.deployKeys.clear()
    state.failDeployKeyRepos.clear()
  })

  it('再スキャンでは、消えたシークレットだけがアーカイブされ、残っているものは維持される', async () => {
    const fixture = await createIntegrationFixture()
    state.repos = [{ name: 'app', full_name: 'test-org/app' }]
    state.repoSecrets.set('test-org/app', ['KEPT_SECRET', 'OLD_SECRET'])

    const first = await scan(fixture)
    expect(first.created).toBe(2)
    expect(first.deleted).toBe(0)

    state.repoSecrets.set('test-org/app', ['KEPT_SECRET'])
    const second = await scan(fixture)
    expect(second.deleted).toBe(1)
    expect(second.updated).toBe(1)

    const rows = await listLocations(fixture.integrationId)
    const kept = rows.find((r) => r.identifier.endsWith(':KEPT_SECRET'))
    const gone = rows.find((r) => r.identifier.endsWith(':OLD_SECRET'))
    expect(kept?.archivedAt).toBeNull()
    expect(gone?.archivedAt).not.toBeNull()
  })

  it('リポジトリ一覧の取得に失敗した場合は DB を触らずに中止する', async () => {
    const fixture = await createIntegrationFixture()
    state.repos = [{ name: 'app', full_name: 'test-org/app' }]
    state.repoSecrets.set('test-org/app', ['A_SECRET', 'B_SECRET'])
    await scan(fixture)

    state.failListing = true
    await expect(scan(fixture)).rejects.toThrow(
      'Failed to list installation repositories, aborting the scan without touching existing data',
    )

    // 既存の location が「0 件検出」と誤認されて全滅していないこと
    const rows = await listLocations(fixture.integrationId)
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.archivedAt === null)).toBe(true)
  })

  it('特定リポジトリの取得失敗は「見えなかっただけ」として、そのリポジトリ配下をアーカイブしない', async () => {
    const fixture = await createIntegrationFixture()
    state.repos = [
      { name: 'app', full_name: 'test-org/app' },
      { name: 'web', full_name: 'test-org/web' },
    ]
    state.repoSecrets.set('test-org/app', ['APP_SECRET'])
    state.repoSecrets.set('test-org/web', ['WEB_SECRET'])
    await scan(fixture)

    // app は取得失敗（見えないだけ）、web は本当にシークレットが消えた
    state.failRepos.add('test-org/app')
    state.repoSecrets.set('test-org/web', [])
    const result = await scan(fixture)
    expect(result.deleted).toBe(1)

    const rows = await listLocations(fixture.integrationId)
    const appRow = rows.find((r) => r.identifier.includes(':test-org/app:'))
    const webRow = rows.find((r) => r.identifier.includes(':test-org/web:'))
    expect(appRow?.archivedAt).toBeNull()
    expect(webRow?.archivedAt).not.toBeNull()
  })

  it('Organization Secret の取得失敗は「見えなかっただけ」として、Organization Secret をアーカイブしない', async () => {
    const fixture = await createIntegrationFixture()
    state.orgSecrets = ['ORG_SECRET_A', 'ORG_SECRET_B']
    state.repos = [{ name: 'app', full_name: 'test-org/app' }]
    state.repoSecrets.set('test-org/app', ['APP_SECRET'])
    const first = await scan(fixture)
    expect(first.created).toBe(3)

    // Organization Secret は取得失敗（見えないだけ）、リポジトリのシークレットは本当に消えた
    state.failOrgSecrets = true
    state.repoSecrets.set('test-org/app', [])
    const result = await scan(fixture)
    expect(result.deleted).toBe(1)

    const rows = await listLocations(fixture.integrationId)
    const orgRows = rows.filter((r) => r.identifier.startsWith('github_org_secret:'))
    const appRow = rows.find((r) => r.identifier.includes(':test-org/app:'))
    expect(orgRows).toHaveLength(2)
    expect(orgRows.every((r) => r.archivedAt === null)).toBe(true)
    expect(appRow?.archivedAt).not.toBeNull()
  })

  it('Organization Secret を取得できたスキャンでは、消えた Organization Secret だけをアーカイブする', async () => {
    const fixture = await createIntegrationFixture()
    state.orgSecrets = ['KEPT_ORG_SECRET', 'OLD_ORG_SECRET']
    await scan(fixture)

    state.orgSecrets = ['KEPT_ORG_SECRET']
    const result = await scan(fixture)
    expect(result.deleted).toBe(1)

    const rows = await listLocations(fixture.integrationId)
    const kept = rows.find((r) => r.identifier.endsWith(':KEPT_ORG_SECRET'))
    const gone = rows.find((r) => r.identifier.endsWith(':OLD_ORG_SECRET'))
    expect(kept?.archivedAt).toBeNull()
    expect(gone?.archivedAt).not.toBeNull()
  })

  it('Deploy Key の存在を同期する: 検出元を付与し、消えたら消失時刻を付け、再検出でクリアする', async () => {
    const fixture = await createIntegrationFixture()
    state.repos = [{ name: 'app', full_name: 'test-org/app' }]
    state.deployKeys.set('test-org/app', [1001, 1002])

    const first = await scan(fixture)
    expect(first.deployKeysCreated).toBe(2)

    const listDeployKeyCredentials = () =>
      db.query.identityCredentials.findMany({
        where: and(
          eq(identityCredentials.organizationId, fixture.organizationId),
          eq(identityCredentials.enrichmentSource, 'scanner'),
        ),
        orderBy: identityCredentials.identifierHint,
      })

    // 作成された行には検出元が付き、存在が確認されている
    let rows = await listDeployKeyCredentials()
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.sourceIntegrationId === fixture.integrationId)).toBe(true)
    expect(rows.every((r) => r.issuerSyncedAt !== null && r.issuerMissingSince === null)).toBe(true)
    expect(rows.every((r) => r.issuerStatus === null)).toBe(true)

    // 1002 が発行元から消えた → 消失時刻が付く（status は archived にならない）
    state.deployKeys.set('test-org/app', [1001])
    await scan(fixture)
    rows = await listDeployKeyCredentials()
    const gone = rows.find((r) => r.identifierHint === '1002')
    const kept = rows.find((r) => r.identifierHint === '1001')
    expect(gone?.issuerMissingSince).not.toBeNull()
    expect(gone?.status).toBe('active')
    expect(kept?.issuerMissingSince).toBeNull()

    // 再検出 → 消失がクリアされる
    state.deployKeys.set('test-org/app', [1001, 1002])
    await scan(fixture)
    rows = await listDeployKeyCredentials()
    expect(rows.find((r) => r.identifierHint === '1002')?.issuerMissingSince).toBeNull()
  })

  it('Deploy Key の取得に失敗したリポジトリがあるスキャンでは消失判定を行わない', async () => {
    const fixture = await createIntegrationFixture()
    state.repos = [
      { name: 'app', full_name: 'test-org/app' },
      { name: 'web', full_name: 'test-org/web' },
    ]
    state.deployKeys.set('test-org/app', [2001])
    state.deployKeys.set('test-org/web', [2002])
    await scan(fixture)

    // app の取得が失敗し、web からは本当にキーが消えた
    state.failDeployKeyRepos.add('test-org/app')
    state.deployKeys.set('test-org/web', [])
    await scan(fixture)

    const rows = await db.query.identityCredentials.findMany({
      where: and(
        eq(identityCredentials.organizationId, fixture.organizationId),
        eq(identityCredentials.enrichmentSource, 'scanner'),
      ),
    })
    // 見えなかっただけの可能性があるため、どちらも消失扱いにしない
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.issuerMissingSince === null)).toBe(true)
  })

  it('切断済みインテグレーションの location は定期スキャンの対象列挙から外れる', async () => {
    // listScanTargets は packages/db の単体テストでも検証しているが、
    // 「切断 → 対象から消える」は誤スキャン防止の要のため実 DB でも確認する
    const { listScanTargets } = await import('@seiton/db')
    const fixture = await createIntegrationFixture()

    const before = await listScanTargets()
    expect(before.some((t) => t.integrationId === fixture.integrationId)).toBe(true)

    await db
      .update(integrations)
      .set({ status: 'disconnected' })
      .where(
        and(
          eq(integrations.id, fixture.integrationId),
          eq(integrations.organizationId, fixture.organizationId),
        ),
      )

    const after = await listScanTargets()
    expect(after.some((t) => t.integrationId === fixture.integrationId)).toBe(false)
  })
})
