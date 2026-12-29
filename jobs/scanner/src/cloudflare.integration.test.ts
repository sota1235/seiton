import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { createIntegrationFixture, credentialHints, locationPaths, type IntegrationFixture } from './integration-test-fixture'
import { createScanLogCollector } from './scan-log-collector'

/**
 * Cloudflare スキャナの実 DB 統合テスト。
 * Cloudflare の API の応答だけをモックし、取得する関数と DB への反映は本物を通す。
 * 取得の失敗で、台帳の Location やトークンが「消えた」と扱われないことを確かめる。
 */

const state = {
  /** スクリプト名 -> シークレット名 */
  scripts: {} as Record<string, string[]>,
  tokens: [] as string[],
  /** 失敗させる API のパス（アカウントより後ろ） */
  failures: new Set<string>(),
}

vi.mock('@seiton/credentials-db/reader', () => ({
  readCloudflareCredential: async () => ({ apiToken: 'itest-token', accountId: 'acct' }),
}))

const { scanCloudflareIntegration } = await import('./cloudflare')

function respond(path: string): unknown {
  if (path === 'tokens/verify') return { id: 'self' }
  if (path === 'tokens') return state.tokens.map((id) => ({ id, name: id }))
  if (path === 'workers/scripts') return Object.keys(state.scripts).map((id) => ({ id }))
  const script = /^workers\/scripts\/(.+)\/secrets$/.exec(path)?.[1]
  if (script) return (state.scripts[script] ?? []).map((name) => ({ name }))
  throw new Error(`Unexpected request in integration test: ${path}`)
}

const scan = ({ integrationId, organizationId }: IntegrationFixture) =>
  scanCloudflareIntegration(integrationId, organizationId, createScanLogCollector())

describe('scanCloudflareIntegration（実 DB）', () => {
  let fixture: IntegrationFixture

  beforeEach(async () => {
    vi.stubGlobal('fetch', async (input: URL) => {
      const path = input.pathname.replace('/client/v4/accounts/acct/', '')
      return state.failures.has(path) || input.pathname === '/client/v4/user/tokens/verify'
        ? Response.json({ success: false, errors: [{ message: 'forbidden (itest)' }] }, { status: 403 })
        : Response.json({ success: true, result: respond(path) })
    })
    // LIKE の `_` は任意の 1 文字に一致するため、名前の近いスクリプトを並べる
    state.scripts = { my_app: ['A', 'B'], 'my-app': ['C', 'D'] }
    state.tokens = ['self', 'token-1', 'token-2']
    state.failures.clear()

    fixture = await createIntegrationFixture('cloudflare')
    await scan(fixture)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('消えたシークレットだけをアーカイブし、取得に失敗したスクリプトの Location は残す', async () => {
    state.scripts = { my_app: ['A'], 'my-app': ['C'] }
    state.failures.add('workers/scripts/my_app/secrets')

    expect((await scan(fixture)).deleted).toBe(1)
    expect(await locationPaths(fixture)).toEqual({
      active: ['acct/my-app/C', 'acct/my_app/A', 'acct/my_app/B'],
      archived: ['acct/my-app/D'],
    })

    // 取得できるようになれば、消えていたものをアーカイブする
    state.failures.clear()
    await scan(fixture)
    expect((await locationPaths(fixture)).archived).toEqual(['acct/my-app/D', 'acct/my_app/B'])
  })

  it('スクリプトがなくなれば、その Location をアーカイブする', async () => {
    state.scripts = { my_app: ['A', 'B'] }

    await scan(fixture)

    expect(await locationPaths(fixture)).toEqual({
      active: ['acct/my_app/A', 'acct/my_app/B'],
      archived: ['acct/my-app/C', 'acct/my-app/D'],
    })
  })

  it.each([
    ['スクリプトの一覧', ['workers/scripts'], 'Cloudflare API error (403)'],
    [
      'すべてのスクリプトのシークレット',
      ['workers/scripts/my_app/secrets', 'workers/scripts/my-app/secrets'],
      '対象の全スクリプト',
    ],
  ])('%sを取得できなければ、DB を触らずに中止する', async (_label, failures, message) => {
    for (const path of failures) state.failures.add(path)

    await expect(scan(fixture)).rejects.toThrow(message)

    expect((await locationPaths(fixture)).archived).toEqual([])
    expect((await credentialHints(fixture)).missing).toEqual([])
  })

  it.each(['tokens', 'tokens/verify'])(
    'トークンの一覧や自身のトークンを取得できない回（%s）は、発行元で消えたと記録しない',
    async (failure) => {
      state.tokens = ['self', 'token-1']
      state.failures.add(failure)

      await scan(fixture)
      expect(await credentialHints(fixture)).toEqual({ present: ['token-1', 'token-2'], missing: [] })

      state.failures.clear()
      await scan(fixture)
      expect(await credentialHints(fixture)).toEqual({ present: ['token-1'], missing: ['token-2'] })
    },
  )
})
