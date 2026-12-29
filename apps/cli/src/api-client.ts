import { createRequire } from 'node:module'
import type { z } from 'zod'
import type { Env, ProxyAuth } from './config'
import { apiError, CliError, EXIT_CODES } from './errors'
import { isStaleToken } from './login-token'
import { PROXY_TOKEN_REUSE_MS, proxyAuthError, proxyAuthorization, type ProxyAuthDeps } from './proxy-auth'

// src/（tsx で実行）と dist/（公開物）のどちらからも package.json は 1 つ上にある
export const CLI_VERSION = (createRequire(import.meta.url)('../package.json') as { version: string }).version

const REQUEST_TIMEOUT_MS = 30_000
/** 回数の上限に達したとき、待ってやり直す時間の合計 */
const RATE_LIMIT_MAX_WAIT_SECONDS = 60
/** 前段のプロキシなど、待つ秒数を返さない 429 のときに待つ時間 */
const RATE_LIMIT_DEFAULT_WAIT_SECONDS = 5

/** 429 でのやり直しを打ち切る条件。呼び出し元が先にあきらめたあとで、書き込みを実行しないようにする */
export type RetryLimit = {
  /** この時刻（ミリ秒）を過ぎるなら待たない */
  until: number
  signal?: AbortSignal
}

export type ApiClientOptions = {
  baseUrl: string
  /**
   * 送るトークンを返す。ログイン前のリクエスト（コード交換）では null。
   * `rejected` には、期限切れなどでサーバーに拒否されたトークンを渡す。同じ値を返せば、やり直さない
   */
  getToken: (rejected: string | null) => Promise<string | null>
  proxyAuth: ProxyAuth
  env: Env
  deps: ProxyAuthDeps & { sleep: (ms: number) => Promise<void>; retryLimit?: RetryLimit }
  /** リクエストの要約を出す（--verbose）。トークンは渡さない */
  log: (message: string) => void
}

export type ApiRequest = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  query?: Record<string, string>
  body?: unknown
  /** この時刻（ミリ秒）を過ぎるなら、429 でやり直さない */
  retryUntil?: number
}

export class ApiClient {
  /** 宛先ごとの Proxy-Authorization。スキャンの完了待ちなど、同じ宛先への繰り返しで署名し直さない */
  private readonly proxyHeaders = new Map<string, { value: string | null; refreshAt: number }>()

  constructor(private readonly options: ApiClientOptions) {}

  async request(path: string, request: ApiRequest = {}): Promise<unknown> {
    const token = await this.options.getToken(null)
    try {
      return await this.send(path, request, token)
    } catch (err) {
      if (!token || !isStaleToken(err)) throw err
      const latest = await this.options.getToken(token)
      if (latest === token) throw err
      // 認証で拒否されたので、まだ何も実行されていない
      return this.send(path, request, latest)
    }
  }

  /** 429 は処理の前に拒否されているので、書き込みでもやり直してよい */
  private async send(path: string, request: ApiRequest, token: string | null): Promise<unknown> {
    const { deps, log } = this.options
    for (let waited = 0; ; ) {
      const result = await this.sendOnce(path, request, token)
      if (!('rateLimited' in result)) return result.body
      const { error, waitSeconds } = result.rateLimited
      // トークンの更新中（token が null）は、ほかのプロセスを待たせるロックを持っているため待たない
      if (token === null || waited + waitSeconds > RATE_LIMIT_MAX_WAIT_SECONDS) throw error
      const until = Math.min(request.retryUntil ?? Infinity, deps.retryLimit?.until ?? Infinity)
      if (Date.now() + waitSeconds * 1000 > until || deps.retryLimit?.signal?.aborted) throw error
      log(`Rate limited. Retrying in ${waitSeconds}s`)
      await deps.sleep(waitSeconds * 1000)
      if (deps.retryLimit?.signal?.aborted) throw error
      waited += waitSeconds
    }
  }

  private async sendOnce(
    path: string,
    { method = 'GET', query = {}, body }: ApiRequest,
    token: string | null,
  ): Promise<{ body: unknown } | { rateLimited: { error: CliError; waitSeconds: number } }> {
    const { baseUrl, proxyAuth, deps, log } = this.options
    const audience = `${baseUrl}${path}`
    const url = new URL(audience)
    url.search = new URLSearchParams(query).toString()

    const proxyHeader = await this.proxyHeader(audience)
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
          `The current proxy auth mode is "${proxyAuth.mode}". If a browser login did not set it up, ask the seiton admin which service account to use and pass it with --proxy-auth and --proxy-service-account.`,
      )
    }

    const json = parseJson(text)
    if (res.ok && json !== undefined) return { body: json }
    if (res.status === 429) {
      const error = apiError(res.status, isRecord(json) ? json : null, baseUrl)
      return { rateLimited: { error, waitSeconds: retryAfterSeconds(res) } }
    }
    if (res.status >= 400 && (json !== undefined || res.status >= 500)) {
      throw apiError(res.status, isRecord(json) ? json : null, baseUrl)
    }
    throw this.connectionError(`${baseUrl} did not respond like seiton (HTTP ${res.status}, not JSON).`)
  }

  private async proxyHeader(audience: string): Promise<string | null> {
    const cached = this.proxyHeaders.get(audience)
    if (cached && Date.now() < cached.refreshAt) return cached.value
    const { proxyAuth, env, deps } = this.options
    const refreshAt = Date.now() + PROXY_TOKEN_REUSE_MS
    const value = await proxyAuthorization(proxyAuth, audience, env, deps)
    this.proxyHeaders.set(audience, { value, refreshAt })
    return value
  }

  private connectionError(message: string): CliError {
    return new CliError('NETWORK', `${message} Check the base URL (--base-url or SEITON_BASE_URL).`, EXIT_CODES.CONNECTION)
  }
}

function retryAfterSeconds(res: Response): number {
  const seconds = Number(res.headers.get('retry-after'))
  return Number.isInteger(seconds) && seconds > 0 ? seconds : RATE_LIMIT_DEFAULT_WAIT_SECONDS
}

function isBlockedByIap(res: Response): boolean {
  if (res.headers.get('x-goog-iap-generated-response') === 'true') return true
  const location = res.headers.get('location')
  return location !== null && URL.canParse(location) && new URL(location).hostname === 'accounts.google.com'
}

/** CLI 自身が読むフィールドだけを検証する */
export function parseResponse<S extends z.ZodTypeAny>(schema: S, body: unknown): z.output<S> {
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new CliError(
      'SERVER',
      'The server returned an unexpected response. Its version may not match the CLI. Update the CLI, or ask the seiton admin to update the server.',
      EXIT_CODES.FAILURE,
    )
  }
  return parsed.data as z.output<S>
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
