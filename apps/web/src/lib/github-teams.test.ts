import { generateKeyPairSync } from 'node:crypto'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/** drizzle の条件式のモック（下の fake テーブルに対して評価できる形にする） */
type Condition =
  | { op: 'eq' | 'ne'; column: string; value: unknown }
  | { op: 'and'; conditions: Condition[] }

type IntegrationRow = {
  id: string
  organizationId: string
  type: string
  status: string
  displayName: string
  createdAt: number
}

type GitHubTeam = { name: string; description: string | null }

/** GitHub 側の状態: Installation ID ごとに、所有する App・インストール先・チームを持つ */
type FakeInstallation = {
  appId: string
  account: { login: string; type: string } | null
  teams: GitHubTeam[]
  /** GET /orgs/{org}/teams を失敗させる場合のエラー */
  teamsError?: Error
}

const mocks = vi.hoisted(() => ({
  integrationRows: [] as IntegrationRow[],
  readGitHubCredential: vi.fn(),
  appOptions: [] as { appId: string; privateKey: string }[],
  installations: new Map<number, FakeInstallation>(),
  teamRequests: [] as { org: string; page: number }[],
}))

function matches(row: IntegrationRow, condition: Condition): boolean {
  if (condition.op === 'and') return condition.conditions.every((c) => matches(row, c))
  const actual = row[condition.column as keyof IntegrationRow]
  return condition.op === 'eq' ? actual === condition.value : actual !== condition.value
}

vi.mock('drizzle-orm', () => ({
  and: (...conditions: Condition[]) => ({ op: 'and', conditions }),
  eq: (column: string, value: unknown) => ({ op: 'eq', column, value }),
  ne: (column: string, value: unknown) => ({ op: 'ne', column, value }),
  asc: (column: string) => ({ op: 'asc', column }),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      integrations: {
        // where を fake テーブルに対して実際に評価する（条件が抜けると他組織の行が混ざる）
        findMany: async ({ where }: { where: Condition }) =>
          mocks.integrationRows
            .filter((row) => matches(row, where))
            .sort((a, b) => a.createdAt - b.createdAt)
            .map(({ id, displayName }) => ({ id, displayName })),
      },
    },
  },
  integrations: {
    organizationId: 'organizationId',
    type: 'type',
    status: 'status',
    createdAt: 'createdAt',
  },
}))

vi.mock('@seiton/credentials-db/reader', () => ({
  readGitHubCredential: mocks.readGitHubCredential,
}))

function githubError(status: number, message: string): Error {
  return Object.assign(new Error(message), { status })
}

vi.mock('@octokit/app', () => ({
  // 実際の GitHub と同じく「その App の Installation」にしかアクセスできないようにする
  App: function App(
    this: { getInstallationOctokit: (installationId: number) => Promise<unknown> },
    options: { appId: string; privateKey: string },
  ) {
    mocks.appOptions.push(options)
    this.getInstallationOctokit = async (installationId: number) => ({
      request: async (route: string, params: { org?: string; page?: number; per_page?: number }) => {
        const installation = mocks.installations.get(installationId)
        if (!installation || installation.appId !== options.appId) {
          throw githubError(404, 'Not Found - https://docs.github.com/rest/apps/apps#get-an-installation-for-the-authenticated-app')
        }
        if (route === 'GET /app/installations/{installation_id}') {
          return { data: { account: installation.account } }
        }
        if (route === 'GET /orgs/{org}/teams') {
          if (params.org !== installation.account?.login) {
            throw githubError(404, 'Not Found')
          }
          if (installation.teamsError) throw installation.teamsError
          const page = params.page ?? 1
          const perPage = params.per_page ?? 30
          mocks.teamRequests.push({ org: params.org ?? '', page })
          return { data: installation.teams.slice((page - 1) * perPage, page * perPage) }
        }
        throw new Error(`unexpected route: ${route}`)
      },
    })
  },
}))

import { GITHUB_NOT_CONNECTED_MESSAGE, loadGitHubTeams } from './github-teams'

/** GitHub がダウンロードさせる形式（PKCS#1）の秘密鍵 */
const { privateKey: rsaKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const PKCS1_PEM = rsaKey.export({ type: 'pkcs1', format: 'pem' }).toString()

function integration(
  overrides: Partial<IntegrationRow> & Pick<IntegrationRow, 'id' | 'organizationId'>,
): IntegrationRow {
  return {
    type: 'github',
    status: 'active',
    displayName: overrides.id,
    createdAt: mocks.integrationRows.length,
    ...overrides,
  }
}

function credential(appId: string, installationId: number, privateKey = PKCS1_PEM) {
  return { type: 'github', appId, privateKey, installationId, method: 'private_key' }
}

const teamsOf = (prefix: string, count: number): GitHubTeam[] =>
  Array.from({ length: count }, (_, i) => ({ name: `${prefix}-${i + 1}`, description: null }))

const ENV_KEYS = ['GITHUB_APP_ID', 'GITHUB_APP_PRIVATE_KEY', 'GITHUB_APP_INSTALLATION_ID'] as const

describe('loadGitHubTeams', () => {
  /** integrationId:organizationId → 認証情報 */
  let credentials: Map<string, ReturnType<typeof credential>>
  const savedEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.integrationRows.length = 0
    mocks.appOptions.length = 0
    mocks.teamRequests.length = 0
    mocks.installations.clear()
    credentials = new Map()
    mocks.readGitHubCredential.mockImplementation(
      async (integrationId: string, organizationId: string) =>
        credentials.get(`${integrationId}:${organizationId}`) ?? null,
    )
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key]
      delete process.env[key]
    }

    // 組織 A: GitHub Organization「acme」に App 100 をインストール済み
    mocks.integrationRows.push(integration({ id: 'int-a', organizationId: 'org-a', displayName: 'Acme GitHub' }))
    credentials.set('int-a:org-a', credential('100', 1001))
    mocks.installations.set(1001, {
      appId: '100',
      account: { login: 'acme', type: 'Organization' },
      teams: [
        { name: 'platform', description: 'Platform team' },
        { name: 'security', description: null },
      ],
    })

    // 組織 B: GitHub Organization「globex」に App 200 をインストール済み
    mocks.integrationRows.push(integration({ id: 'int-b', organizationId: 'org-b', displayName: 'Globex GitHub' }))
    credentials.set('int-b:org-b', credential('200', 2001))
    mocks.installations.set(2001, {
      appId: '200',
      account: { login: 'globex', type: 'Organization' },
      teams: [{ name: 'globex-secret-project', description: 'confidential' }],
    })
  })

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key]
      else process.env[key] = savedEnv[key]
    }
    vi.restoreAllMocks()
  })

  describe('テナントの分離', () => {
    it('呼び出した組織が接続している GitHub Organization のチームを返す', async () => {
      const result = await loadGitHubTeams('org-a')

      expect(result).toEqual({
        ok: true,
        teams: [
          { name: 'platform', description: 'Platform team' },
          { name: 'security', description: null },
        ],
      })
    })

    it('他の組織が接続している GitHub Organization のチームは返さない', async () => {
      const a = await loadGitHubTeams('org-a')
      const b = await loadGitHubTeams('org-b')

      expect(a.ok && a.teams.map((t) => t.name)).toEqual(['platform', 'security'])
      expect(b.ok && b.teams.map((t) => t.name)).toEqual(['globex-secret-project'])
    })

    it('認証情報は、呼び出した組織のインテグレーションのものだけを読む', async () => {
      await loadGitHubTeams('org-a')

      expect(mocks.readGitHubCredential).toHaveBeenCalledTimes(1)
      expect(mocks.readGitHubCredential).toHaveBeenCalledWith('int-a', 'org-a')
      expect(mocks.appOptions.map((o) => o.appId)).toEqual(['100'])
    })

    it('GitHub インテグレーションの無い組織には、環境変数の GitHub App があっても何も返さない', async () => {
      // 以前の実装が使っていた、プロセス共通（運営側）の GitHub App
      process.env['GITHUB_APP_ID'] = '900'
      process.env['GITHUB_APP_PRIVATE_KEY'] = PKCS1_PEM
      process.env['GITHUB_APP_INSTALLATION_ID'] = '9001'
      mocks.installations.set(9001, {
        appId: '900',
        account: { login: 'operator-org', type: 'Organization' },
        teams: [{ name: 'operator-internal', description: null }],
      })

      const result = await loadGitHubTeams('org-without-github')

      expect(result).toEqual({ ok: false, status: 400, error: GITHUB_NOT_CONNECTED_MESSAGE })
      expect(mocks.appOptions).toEqual([])
      expect(mocks.readGitHubCredential).not.toHaveBeenCalled()
    })

    it('GitHub インテグレーションのある組織でも、環境変数の GitHub App は使わない', async () => {
      process.env['GITHUB_APP_ID'] = '900'
      process.env['GITHUB_APP_PRIVATE_KEY'] = PKCS1_PEM
      process.env['GITHUB_APP_INSTALLATION_ID'] = '9001'
      mocks.installations.set(9001, {
        appId: '900',
        account: { login: 'operator-org', type: 'Organization' },
        teams: [{ name: 'operator-internal', description: null }],
      })

      const result = await loadGitHubTeams('org-a')

      expect(result.ok && result.teams.map((t) => t.name)).toEqual(['platform', 'security'])
      expect(mocks.appOptions.map((o) => o.appId)).toEqual(['100'])
    })

    it('他の組織の Installation ID を自分の App と組み合わせて登録しても、チームは読めない', async () => {
      // 組織 C が、自分の App（300）に組織 B の Installation ID（2001）を組み合わせて接続した場合
      mocks.integrationRows.push(integration({ id: 'int-c', organizationId: 'org-c', displayName: 'Mallory' }))
      credentials.set('int-c:org-c', credential('300', 2001))

      const result = await loadGitHubTeams('org-c')

      expect(result).toEqual({
        ok: false,
        status: 502,
        error:
          'GitHub インテグレーション「Mallory」の認証情報で GitHub に接続できませんでした。App ID・Installation ID・Private Key が正しいか確認してください。',
      })
    })
  })

  describe('対象にするインテグレーション', () => {
    it('GitHub インテグレーションが無ければ、接続を案内する', async () => {
      const result = await loadGitHubTeams('org-without-github')

      expect(result).toEqual({ ok: false, status: 400, error: GITHUB_NOT_CONNECTED_MESSAGE })
      expect(GITHUB_NOT_CONNECTED_MESSAGE).toContain('Integrations 画面で GitHub を接続')
    })

    it('切断済みのインテグレーションは使わない', async () => {
      mocks.integrationRows.push(
        integration({ id: 'int-d', organizationId: 'org-d', status: 'disconnected' }),
      )
      credentials.set('int-d:org-d', credential('100', 1001))

      const result = await loadGitHubTeams('org-d')

      expect(result).toEqual({ ok: false, status: 400, error: GITHUB_NOT_CONNECTED_MESSAGE })
      expect(mocks.readGitHubCredential).not.toHaveBeenCalled()
    })

    it('GitHub 以外のインテグレーションは使わない', async () => {
      mocks.integrationRows.push(integration({ id: 'int-aws', organizationId: 'org-e', type: 'aws' }))

      const result = await loadGitHubTeams('org-e')

      expect(result).toEqual({ ok: false, status: 400, error: GITHUB_NOT_CONNECTED_MESSAGE })
    })

    it('複数の GitHub インテグレーションがある場合は、接続した順にまとめて返す', async () => {
      mocks.integrationRows.push(
        integration({ id: 'int-a2', organizationId: 'org-a', displayName: 'Acme Labs GitHub' }),
      )
      credentials.set('int-a2:org-a', credential('101', 1002))
      mocks.installations.set(1002, {
        appId: '101',
        account: { login: 'acme-labs', type: 'Organization' },
        teams: [
          { name: 'research', description: null },
          // 1 つ目の Organization と同名のチーム
          { name: 'platform', description: 'Labs platform' },
        ],
      })

      const result = await loadGitHubTeams('org-a')

      expect(result).toEqual({
        ok: true,
        teams: [
          { name: 'platform', description: 'Platform team' },
          { name: 'security', description: null },
          { name: 'research', description: null },
        ],
      })
    })

    it('取得できない接続が 1 つでもあれば、一部だけを返さずに失敗にする', async () => {
      mocks.integrationRows.push(
        integration({ id: 'int-a2', organizationId: 'org-a', displayName: 'Acme Labs GitHub' }),
      )
      // int-a2 には認証情報が無い

      const result = await loadGitHubTeams('org-a')

      expect(result).toEqual({
        ok: false,
        status: 400,
        error:
          'GitHub インテグレーション「Acme Labs GitHub」に認証情報が設定されていません。詳細ページの「接続設定」で認証情報を設定してください。',
      })
    })
  })

  describe('認証情報', () => {
    it('秘密鍵は正規化してから GitHub App の認証に使う', async () => {
      // コピー & ペーストで改行が literal な \n になった鍵
      credentials.set('int-a:org-a', credential('100', 1001, PKCS1_PEM.replace(/\n/g, '\\n')))

      const result = await loadGitHubTeams('org-a')

      expect(result.ok).toBe(true)
      expect(mocks.appOptions).toHaveLength(1)
      expect(mocks.appOptions[0]?.privateKey).toMatch(/^-----BEGIN PRIVATE KEY-----\n/)
    })

    it('パースできない秘密鍵は、GitHub を呼ばずに設定し直しを案内する', async () => {
      credentials.set('int-a:org-a', credential('100', 1001, 'not a pem'))

      const result = await loadGitHubTeams('org-a')

      expect(result).toEqual({
        ok: false,
        status: 400,
        error:
          'GitHub インテグレーション「Acme GitHub」の秘密鍵をパースできませんでした。詳細ページの「接続設定」で認証情報を設定し直してください。',
      })
      expect(mocks.appOptions).toEqual([])
    })

    it('復号した秘密鍵を結果やエラー文言に含めない', async () => {
      mocks.installations.get(1001)!.teamsError = githubError(500, 'Server Error')

      const failed = await loadGitHubTeams('org-a')
      const succeeded = await loadGitHubTeams('org-b')

      const body = PKCS1_PEM.split('\n')[1] ?? ''
      expect(body.length).toBeGreaterThan(20)
      expect(JSON.stringify(failed)).not.toContain(body)
      expect(JSON.stringify(succeeded)).not.toContain(body)
    })
  })

  describe('GitHub からの取得', () => {
    it('100 件を超えるチームはページをたどってすべて取得する', async () => {
      mocks.installations.get(1001)!.teams = teamsOf('team', 250)

      const result = await loadGitHubTeams('org-a')

      expect(result.ok && result.teams).toHaveLength(250)
      expect(mocks.teamRequests).toEqual([
        { org: 'acme', page: 1 },
        { org: 'acme', page: 2 },
        { org: 'acme', page: 3 },
      ])
    })

    it('ちょうど 100 件のときは、次のページが空であることを確かめて終える', async () => {
      mocks.installations.get(1001)!.teams = teamsOf('team', 100)

      const result = await loadGitHubTeams('org-a')

      expect(result.ok && result.teams).toHaveLength(100)
      expect(mocks.teamRequests.map((r) => r.page)).toEqual([1, 2])
    })

    it('ページ数の上限に達したら、際限なく取得を続けずに失敗にする', async () => {
      mocks.installations.get(1001)!.teams = teamsOf('team', 3500)

      const result = await loadGitHubTeams('org-a')

      expect(result).toEqual({
        ok: false,
        status: 502,
        error:
          'GitHub インテグレーション「Acme GitHub」のチームが多すぎるため（3000 件以上）、取得を中止しました。',
      })
      expect(mocks.teamRequests).toHaveLength(30)
    })

    it('Organization 以外のアカウントにインストールされた App では同期できない', async () => {
      mocks.installations.get(1001)!.account = { login: 'someone', type: 'User' }

      const result = await loadGitHubTeams('org-a')

      expect(result).toEqual({
        ok: false,
        status: 400,
        error:
          'GitHub インテグレーション「Acme GitHub」の GitHub App は、Organization 以外のアカウントにインストールされています。チームを同期するには、Organization にインストールした GitHub App を接続してください。',
      })
      expect(mocks.teamRequests).toEqual([])
    })

    it('App にチームを読む権限が無いときは、必要な権限を案内する', async () => {
      mocks.installations.get(1001)!.teamsError = githubError(
        403,
        'Resource not accessible by integration - https://docs.github.com/rest/teams/teams#list-teams',
      )

      const result = await loadGitHubTeams('org-a')

      expect(result).toEqual({
        ok: false,
        status: 502,
        error:
          'GitHub インテグレーション「Acme GitHub」の GitHub App に、チームを読み取る権限がありません。App の Organization permissions で Members を Read-only にし、Organization 側で権限のリクエストを承認してください。',
      })
    })

    it('App ID や Private Key が誤っているときは、認証情報の確認を案内する', async () => {
      mocks.installations.get(1001)!.teamsError = githubError(
        401,
        'A JSON web token could not be decoded',
      )

      const result = await loadGitHubTeams('org-a')

      expect(result.ok).toBe(false)
      expect(!result.ok && result.error).toContain('App ID・Installation ID・Private Key が正しいか確認してください')
    })

    it('レート制限など権限以外の 403 は、権限不足として案内しない', async () => {
      mocks.installations.get(1001)!.teamsError = githubError(403, 'API rate limit exceeded for installation')

      const result = await loadGitHubTeams('org-a')

      expect(result).toEqual({
        ok: false,
        status: 502,
        error:
          'GitHub インテグレーション「Acme GitHub」からチームを取得できませんでした。時間をおいてもう一度お試しください。',
      })
    })

    it('GitHub のエラーメッセージはそのまま返さず、ログにだけ残す', async () => {
      const error = githubError(500, 'internal detail from github - https://docs.github.com/internal')
      mocks.installations.get(1001)!.teamsError = error

      const result = await loadGitHubTeams('org-a')

      expect(!result.ok && result.error).not.toContain('internal detail')
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining('int-a'), error)
    })
  })
})
