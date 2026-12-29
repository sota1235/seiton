import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { vi } from 'vitest'
import type { CliDeps } from './context'
import { run } from './program'
import { fileStore, type TokenStore } from './token-store'

export const TOKEN = `seiton_pat_${'a'.repeat(39)}WXYZ`
export const BASE_URL = 'https://seiton.example.com'
export const TOKEN_INFO = { id: 'tok-1', name: 'laptop', scope: 'read', expiresAt: '2027-03-01T00:00:00.000Z' }
export const ME = { user: { id: 'u1', name: 'Alice' }, role: 'member', authMethod: 'token', token: TOKEN_INFO }

/** n 回目に発行したブラウザログインのトークン */
export const accessToken = (n: number) => `seiton_at_${String(n).repeat(43)}`
export const refreshToken = (n: number) => `seiton_rt_${String(n).repeat(86)}`
export const issuedLogin = (n: number) => ({
  token: { ...TOKEN_INFO, name: `laptop-${n}` },
  accessToken: accessToken(n),
  expiresIn: 3600,
  refreshToken: refreshToken(n),
})

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers })
}

export const rateLimited = (retryAfter: number) =>
  jsonResponse({ error: 'Too many requests', code: 'RATE_LIMITED' }, 429, { 'Retry-After': String(retryAfter) })

export function memoryStore(): TokenStore & { values: Map<string, string> } {
  const values = new Map<string, string>()
  return {
    values,
    get: async (profile) => values.get(profile) ?? null,
    set: async (profile, value) => {
      values.set(profile, value)
    },
    delete: async (profile) => {
      values.delete(profile)
    },
  }
}

/** 外部とのやりとりを差し替えた CLI。設定ファイルだけは一時ディレクトリに実際に書く */
export function createTestCli(env: Record<string, string> = {}) {
  const configDir = mkdtempSync(path.join(tmpdir(), 'seiton-cli-'))
  const fullEnv = { SEITON_CONFIG_DIR: configDir, ...env }
  const out: string[] = []
  const err: string[] = []
  const keyring = memoryStore()
  const fetchMock = vi.fn<typeof fetch>()
  const deps: CliDeps = {
    env: fullEnv,
    cwd: () => configDir,
    isTTY: false,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    readStdin: async () => '',
    openBrowser: vi.fn(),
    // ロックを待つ間に、ほかの処理を進められるようにする
    sleep: vi.fn(() => new Promise<void>((resolve) => setImmediate(resolve))),
    fetch: fetchMock,
    gcloudAccessToken: async () => 'gcloud-access-token',
    stores: { keyring, file: fileStore(fullEnv, (message) => err.push(`warning: ${message}`)) },
  }

  return {
    configDir,
    deps,
    keyring,
    fetchMock,
    async run(...argv: string[]) {
      out.length = 0
      err.length = 0
      const exitCode = await run(argv, deps)
      return { exitCode, stdout: out.join('\n'), stderr: err.join('\n') }
    },
    /** n 回目のリクエスト */
    request(index = 0) {
      const [url, init] = fetchMock.mock.calls[index]!
      return {
        url: String(url),
        method: init?.method,
        headers: new Headers(init?.headers),
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      }
    },
  }
}

/** 実際には待たず、時計だけを進める。使ったテストは vi.useRealTimers() で戻す */
export function skipSleep(cli: ReturnType<typeof createTestCli>) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.mocked(cli.deps.sleep).mockImplementation(async (ms) => {
    vi.setSystemTime(Date.now() + ms)
  })
}

/** ブラウザの代わりに、承認画面の URL を受け取ってコールバックを呼ぶ */
export function approveInBrowser(cli: ReturnType<typeof createTestCli>, extra: Record<string, string> = {}) {
  const seen: { authorize?: URL } = {}
  cli.deps.openBrowser = (value) => {
    const url = new URL(value)
    seen.authorize = url
    const query = new URLSearchParams({ code: 'the-code', state: url.searchParams.get('state')!, ...extra })
    void fetch(`http://127.0.0.1:${url.searchParams.get('port')}/callback?${query}`)
  }
  return seen
}

export const loggedInEnv = { SEITON_TOKEN: TOKEN, SEITON_BASE_URL: BASE_URL }
