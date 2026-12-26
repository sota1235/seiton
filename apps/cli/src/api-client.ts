import { createRequire } from 'node:module'
import type { Env, ProxyAuth } from './config'
import { apiError, CliError, EXIT_CODES } from './errors'
import { proxyAuthError, proxyAuthorization, type ProxyAuthDeps } from './proxy-auth'

// src/（tsx で実行）と dist/（公開物）のどちらからも package.json は 1 つ上にある
export const CLI_VERSION = (createRequire(import.meta.url)('../package.json') as { version: string }).version

const REQUEST_TIMEOUT_MS = 30_000

export type ApiClientOptions = {
  baseUrl: string
  /** ログイン前のリクエスト（コード交換）では null */
  token: string | null
  proxyAuth: ProxyAuth
  env: Env
  deps: ProxyAuthDeps
  /** リクエストの要約を出す（--verbose）。トークンは渡さない */
  log: (message: string) => void
}

export type ApiRequest = {
  method?: 'GET' | 'POST'
  query?: Record<string, string>
  body?: unknown
}

export class ApiClient {
  constructor(private readonly options: ApiClientOptions) {}

  async request(path: string, { method = 'GET', query = {}, body }: ApiRequest = {}): Promise<unknown> {
    const { baseUrl, token, proxyAuth, env, deps, log } = this.options
    const audience = `${baseUrl}${path}`
    const url = new URL(audience)
    url.search = new URLSearchParams(query).toString()

    const proxyHeader = await proxyAuthorization(proxyAuth, audience, env, deps)
    const headers = {
      Accept: 'application/json',
      'User-Agent': `seiton-cli/${CLI_VERSION}`,
      'X-Seiton-CLI-Version': CLI_VERSION,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(proxyHeader ? { 'Proxy-Authorization': proxyHeader } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    }

    const startedAt = Date.now()
    let res: Response
    let text: string
    try {
      res = await deps.fetch(url, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        // API はリダイレクトを返さない。返ってきたらログイン画面やプロキシなので、追わずに判定する
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      text = await res.text()
    } catch (err) {
      const cause = (err as Error).cause
      const reason = cause instanceof Error ? cause.message : (err as Error).message
      throw this.connectionError(`Cannot reach ${baseUrl} (${reason}).`)
    }
    log(`${method} ${url} -> ${res.status} (${Date.now() - startedAt}ms)`)

    if (isBlockedByIap(res)) {
      throw proxyAuthError(
        `Blocked by the proxy in front of seiton (Cloud IAP, HTTP ${res.status}). ` +
          `The current proxy auth mode is "${proxyAuth.mode}". Set it with \`seiton auth login --proxy-auth\`.`,
      )
    }

    const json = parseJson(text)
    if (res.ok && json !== undefined) return json
    if (res.status >= 400 && (json !== undefined || res.status >= 500)) {
      throw apiError(res.status, isRecord(json) ? json : null, baseUrl)
    }
    throw this.connectionError(`${baseUrl} did not respond like seiton (HTTP ${res.status}, not JSON).`)
  }

  private connectionError(message: string): CliError {
    return new CliError('NETWORK', `${message} Check the base URL (--base-url or SEITON_BASE_URL).`, EXIT_CODES.CONNECTION)
  }
}

function isBlockedByIap(res: Response): boolean {
  if (res.headers.get('x-goog-iap-generated-response') === 'true') return true
  const location = res.headers.get('location')
  return location !== null && URL.canParse(location) && new URL(location).hostname === 'accounts.google.com'
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
