import { describe, it, expect, beforeEach, vi } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { db, identityLocations } from '@seiton/db'
import { createIntegrationFixture, credentialHints, locationPaths, type IntegrationFixture } from './integration-test-fixture'
import { createScanLogCollector } from './scan-log-collector'

/**
 * Google Cloud スキャナの実 DB 統合テスト。
 * Google Cloud の API の応答だけをモックし、取得する関数と DB への反映は本物を通す。
 * 取得の失敗で、台帳の Location やキーが「消えた」と扱われないことを確かめる。
 */

type FakeProject = {
  secrets: string[]
  /** SA のメールアドレス -> キー ID */
  serviceAccounts: Record<string, string[]>
  apiKeys: string[]
}

const state = vi.hoisted(() => ({
  credential: {} as Record<string, unknown>,
  /** 組織のスキャンで、親（organizations/... や folders/...）の直下にあるプロジェクト */
  projectsByParent: {} as Record<string, string[]>,
  foldersByParent: {} as Record<string, string[]>,
  projects: {} as Record<string, FakeProject>,
  /** 失敗させる取得（「種別:対象」）-> 投げるエラー */
  failures: new Map<string, Error>(),
}))

function failIfRequested(key: string) {
  const error = state.failures.get(key)
  if (error) throw error
}

vi.mock('@seiton/credentials-db/reader', () => ({ readGCPCredential: async () => state.credential }))

vi.mock('./gcp-clients', () => {
  const projectOf = (resourceName: string) => resourceName.split('/')[1] ?? ''
  return {
    createGCPClients: async () => ({
      secretManager: {
        async *listSecretsAsync({ parent }: { parent: string }) {
          const projectId = projectOf(parent)
          // 途中まで返してから失敗しても、取得できた分だけで判定しないことも同時に確かめる
          for (const name of state.projects[projectId]?.secrets ?? []) yield { name: `${parent}/secrets/${name}` }
          failIfRequested(`secrets:${projectId}`)
        },
      },
      iam: {
        projects: {
          serviceAccounts: {
            list: async ({ name }: { name: string }) => {
              failIfRequested(`serviceAccounts:${projectOf(name)}`)
              const accounts = Object.keys(state.projects[projectOf(name)]?.serviceAccounts ?? {})
              return { data: { accounts: accounts.map((email) => ({ email })) } }
            },
            keys: {
              list: async ({ name }: { name: string }) => {
                const email = name.split('/').pop() ?? ''
                failIfRequested(`serviceAccountKeys:${email}`)
                const keys = state.projects[projectOf(name)]?.serviceAccounts[email] ?? []
                return { data: { keys: keys.map((id) => ({ name: `${name}/keys/${id}` })) } }
              },
            },
          },
        },
      },
      apiKeys: {
        projects: {
          locations: {
            keys: {
              list: async ({ parent }: { parent: string }) => {
                failIfRequested(`apiKeys:${projectOf(parent)}`)
                return { data: { keys: (state.projects[projectOf(parent)]?.apiKeys ?? []).map((uid) => ({ uid })) } }
              },
            },
          },
        },
      },
      resourceManager: {
        async *listProjectsAsync({ parent }: { parent: string }) {
          failIfRequested(`projects:${parent}`)
          for (const projectId of state.projectsByParent[parent] ?? []) yield { projectId, state: 'ACTIVE' }
        },
        getProject: async ({ name }: { name: string }) => [{ name: `projects/number-of-${projectOf(name)}` }],
      },
      folders: {
        async *listFoldersAsync({ parent }: { parent: string }) {
          failIfRequested(`folders:${parent}`)
          for (const name of state.foldersByParent[parent] ?? []) yield { name, state: 'ACTIVE' }
        },
      },
    }),
  }
})

const { scanGCPIntegration } = await import('./gcp')

const denied = () => new Error('7 PERMISSION_DENIED (itest)')

/** Secret Manager API が無効というエラー。consumer は、API が無効になっているプロジェクト */
const apiDisabled = (consumer: string) =>
  Object.assign(new Error('Secret Manager API has not been used (itest)'), {
    reason: 'SERVICE_DISABLED',
    errorInfoMetadata: { service: 'secretmanager.googleapis.com', consumer },
  })

const scan = ({ integrationId, organizationId }: IntegrationFixture) =>
  scanGCPIntegration(integrationId, organizationId, createScanLogCollector())

const emptyProject = (): FakeProject => ({ secrets: [], serviceAccounts: {}, apiKeys: [] })

describe('scanGCPIntegration（実 DB）', () => {
  let app: FakeProject
  let web: FakeProject
  let fixture: IntegrationFixture

  beforeEach(async () => {
    state.credential = { authMethod: 'service_account_key', serviceAccountKeyJson: '{}', organizationId: '1' }
    app = { secrets: ['app-1', 'app-2'], serviceAccounts: { 'app@itest': ['app-sa-key'] }, apiKeys: ['app-api-key'] }
    web = { secrets: ['web-1', 'web-2'], serviceAccounts: { 'web@itest': ['web-sa-key'] }, apiKeys: ['web-api-key'] }
    state.projects = { app, web }
    // web はフォルダの中に置く
    state.projectsByParent = { 'organizations/1': ['app'], 'folders/2': ['web'] }
    state.foldersByParent = { 'organizations/1': ['folders/2'] }
    state.failures.clear()

    fixture = await createIntegrationFixture('gcp')
    await scan(fixture)
  })

  it('消えたシークレットだけをアーカイブし、取得に失敗したプロジェクトの Location は残す', async () => {
    app.secrets = ['app-1']
    web.secrets = ['web-1']
    state.failures.set('secrets:web', denied())

    expect((await scan(fixture)).deleted).toBe(1)
    expect(await locationPaths(fixture)).toEqual({
      active: ['app/app-1', 'web/web-1', 'web/web-2'],
      archived: ['app/app-2'],
    })

    // 取得できるようになれば、消えていたものをアーカイブする
    state.failures.clear()
    await scan(fixture)
    expect(await locationPaths(fixture)).toEqual({
      active: ['app/app-1', 'web/web-1'],
      archived: ['app/app-2', 'web/web-2'],
    })
  })

  it('プロジェクトがなくなれば、その Location をアーカイブする', async () => {
    state.projectsByParent['folders/2'] = []

    await scan(fixture)

    expect(await locationPaths(fixture)).toEqual({ active: ['app/app-1', 'app/app-2'], archived: ['web/web-1', 'web/web-2'] })
  })

  it.each(['projects:organizations/1', 'folders:organizations/1', 'projects:folders/2'])(
    'プロジェクトを列挙できなければ（%s）、DB を触らずに中止する',
    async (failure) => {
      state.failures.set(failure, denied())

      await expect(scan(fixture)).rejects.toThrow('PERMISSION_DENIED')

      expect((await locationPaths(fixture)).archived).toEqual([])
      expect((await credentialHints(fixture)).missing).toEqual([])
    },
  )

  it('どのプロジェクトでも何も取得できなければ、DB を触らずに中止する', async () => {
    for (const projectId of ['app', 'web']) {
      state.failures.set(`secrets:${projectId}`, denied())
      state.failures.set(`serviceAccounts:${projectId}`, denied())
      state.failures.set(`apiKeys:${projectId}`, denied())
    }

    await expect(scan(fixture)).rejects.toThrow('いずれも取得できませんでした')

    expect((await locationPaths(fixture)).archived).toEqual([])
    expect((await credentialHints(fixture)).missing).toEqual([])
  })

  it('対象のプロジェクトで API が無効なら、理由を付けてアーカイブする', async () => {
    state.failures.set('secrets:web', apiDisabled('projects/number-of-web'))

    await scan(fixture)

    expect(await locationPaths(fixture)).toEqual({ active: ['app/app-1', 'app/app-2'], archived: ['web/web-1', 'web/web-2'] })
    const withReason = await db.query.identityLocations.findMany({
      where: and(eq(identityLocations.integrationId, fixture.integrationId), eq(identityLocations.archivedReason, 'api_disabled')),
    })
    expect(withReason).toHaveLength(2)
  })

  it('API が無効なのが別のプロジェクトなら、Location を残す', async () => {
    // 接続用サービスアカウントが属するプロジェクトで無効だと、すべてのプロジェクトで失敗する
    state.failures.set('secrets:app', apiDisabled('projects/number-of-seiton'))
    state.failures.set('secrets:web', apiDisabled('projects/number-of-seiton'))

    await scan(fixture)

    expect((await locationPaths(fixture)).archived).toEqual([])
  })

  it.each(['serviceAccounts:web', 'serviceAccountKeys:web@itest'])(
    'SA キーを取得できなかったプロジェクト（%s）のキーは、発行元で消えたと記録しない',
    async (failure) => {
      state.projects = { app: emptyProject(), web: { ...emptyProject(), serviceAccounts: { 'web@itest': [] } } }
      state.failures.set(failure, denied())

      await scan(fixture)

      expect(await credentialHints(fixture)).toEqual({
        present: ['web-sa-key'],
        missing: ['app-api-key', 'app-sa-key', 'web-api-key'],
      })
    },
  )

  it('API キーを取得できなかったプロジェクトのキーは、発行元で消えたと記録しない', async () => {
    state.projects = { app: emptyProject(), web: emptyProject() }
    state.failures.set('apiKeys:web', denied())

    await scan(fixture)

    expect(await credentialHints(fixture)).toEqual({
      present: ['web-api-key'],
      missing: ['app-api-key', 'app-sa-key', 'web-sa-key'],
    })
  })
})
