import { randomBytes } from 'node:crypto'
import type { Command } from 'commander'
import { isBearerTokenFormat } from '@seiton/shared/api-token'
import { ApiClient, parseResponse, type ApiClientOptions, type RetryLimit } from './api-client'
import { assertProfileName, loadProfile, normalizeBaseUrl, type Env, type Profile, type ProxyAuth } from './config'
import { CliError, configError, notLoggedInError, usageError } from './errors'
import {
  issuedLoginSchema,
  isStaleToken,
  isUsable,
  parseLoginTokens,
  toLoginTokens,
  withTokenLock,
  type LoginTokens,
} from './login-token'
import { formatOutput, moreResultsHint, type ListView, type OutputFormat } from './output'
import type { ProxyAuthDeps } from './proxy-auth'
import { readToken, type TokenStorage, type TokenStores } from './token-store'

/** 外部とのやりとり。テストで差し替えられるようにまとめる */
export type CliDeps = ProxyAuthDeps & {
  env: Env
  /** カレントディレクトリが削除されていると失敗するため、使うコマンドだけが呼ぶ */
  cwd: () => string
  isTTY: boolean
  stdout: (text: string) => void
  stderr: (text: string) => void
  readStdin: () => Promise<string>
  openBrowser: (url: string) => void
  sleep: (ms: number) => Promise<void>
  stores: TokenStores
  /** 指定がなければ、リクエストごとに決まった時間まで待つ */
  retryLimit?: RetryLimit
}

type GlobalOptions = {
  format?: OutputFormat
  baseUrl?: string
  profile?: string
  quiet?: boolean
  verbose?: boolean
  yes?: boolean
  dryRun?: boolean
}

export type TokenSource = 'env' | TokenStorage
type ActiveToken = { value: string; source: TokenSource; refreshable: boolean }

/** 1 回のコマンド実行で使う設定。グローバルフラグ > 環境変数 > 設定ファイルの順に解決する */
export class CliContext {
  private constructor(
    readonly deps: CliDeps,
    readonly profileName: string,
    readonly profile: Profile | null,
    private readonly options: GlobalOptions,
  ) {}

  static async create(deps: CliDeps, command: Command): Promise<CliContext> {
    const options = command.optsWithGlobals<GlobalOptions>()
    const profileName = assertProfileName(options.profile ?? (deps.env['SEITON_PROFILE'] || 'default'))
    return new CliContext(deps, profileName, await loadProfile(deps.env, profileName), options)
  }

  get baseUrl(): string {
    const value = this.options.baseUrl ?? (this.deps.env['SEITON_BASE_URL'] || this.profile?.baseUrl)
    if (!value) {
      throw usageError('The seiton URL is not set. Run `seiton auth login --base-url https://<your seiton>`.')
    }
    return normalizeBaseUrl(value)
  }

  get confirmed(): boolean {
    return this.options.yes === true
  }

  get dryRun(): boolean {
    return this.options.dryRun === true
  }

  get verbose(): boolean {
    return this.options.verbose === true
  }

  get proxyAuth(): ProxyAuth {
    // 設定は接続先ごとのもの。別の接続先に、プロキシ用の資格情報を送らない
    if (!this.profile?.proxyAuth || this.baseUrl !== this.profile.baseUrl) return { mode: 'none' }
    return this.profile.proxyAuth
  }

  /** 使うトークンを返す。ログインのアクセストークンが切れていれば更新する */
  async token(rejected: string | null = null): Promise<ActiveToken> {
    const fromEnv = this.deps.env['SEITON_TOKEN']
    if (fromEnv) {
      return { value: assertTokenFormat(fromEnv.trim(), 'SEITON_TOKEN'), source: 'env', refreshable: false }
    }

    const saved = this.profile?.token
    if (!saved) throw notLoggedInError('Not logged in. Run `seiton auth login` (or set SEITON_TOKEN).')
    // 保存したトークンを、発行元と違うサーバーに送らない
    if (this.baseUrl !== this.profile?.baseUrl) {
      throw notLoggedInError(
        `The saved token is for ${this.profile?.baseUrl}, not ${this.baseUrl}. Log in to it with another --profile.`,
      )
    }
    const stored = await this.readSaved(saved.storage)
    const login = this.parseSavedLogin(stored)
    if (!login) return { value: stored, source: saved.storage, refreshable: false }
    const value = isUsable(login, rejected) ? login.accessToken : await this.refresh(saved.storage, rejected)
    return { value, source: saved.storage, refreshable: true }
  }

  private async readSaved(storage: TokenStorage): Promise<string> {
    const value = await readToken(this.deps.stores, this.profileName, storage)
    if (!value) throw notLoggedInError('The saved token is gone. Run `seiton auth login`.')
    return value
  }

  private parseSavedLogin(stored: string): LoginTokens | null {
    const login = parseLoginTokens(stored)
    // 設定を読んだあとに、ほかのプロセスが別の接続先にログインし直した
    if (login && login.baseUrl !== this.baseUrl) {
      throw notLoggedInError(`The saved login has changed to ${login.baseUrl}. Run the command again.`)
    }
    return login
  }

  private async refresh(storage: TokenStorage, rejected: string | null): Promise<string> {
    return withTokenLock(this.deps, async (assertHeld) => {
      // 待っている間に、ほかのプロセスが更新したかもしれない
      const stored = await this.readSaved(storage)
      const login = this.parseSavedLogin(stored)
      if (!login) throw notLoggedInError('The saved login was replaced with an API token. Run the command again.')
      if (isUsable(login, rejected)) return login.accessToken

      const { refreshToken, refreshAttemptId: attemptId = randomBytes(32).toString('base64url') } = login
      await assertHeld()
      // 結果が分からないまま終わっても次の実行でやり直せるよう、送る前に残す。
      // 保存できないなら、更新した値も失って盗難と間違えられるため、送らない
      if (!login.refreshAttemptId) {
        const pending: LoginTokens = { ...login, refreshAttemptId: attemptId }
        await this.deps.stores[storage].set(this.profileName, JSON.stringify(pending)).catch((err: unknown) => {
          throw configError(`Cannot save the refreshed login: ${(err as Error).message}`)
        })
        await assertHeld()
      }
      const request = () =>
        this.client(null).request('/api/cli/auth/refresh', { method: 'POST', body: { refreshToken, attemptId } })
      let response: unknown
      try {
        // サーバーで更新が済んでいても、まだ使っていなければ、やり直しで同じトークンを受け取れる
        response = await request().catch((err: unknown) => {
          if (err instanceof CliError && (err.code === 'NETWORK' || err.code === 'SERVER')) return request()
          throw err
        })
      } catch (err) {
        // ロックを奪い合ったなどの理由で、ほかのプロセスが先に更新して保存していたら、それを使う
        const latest = isStaleToken(err) ? this.parseSavedLogin(await this.readSaved(storage)) : null
        if (latest && latest.refreshToken !== refreshToken && isUsable(latest, rejected)) return latest.accessToken
        throw err
      }
      const refreshed = toLoginTokens(login.baseUrl, parseResponse(issuedLoginSchema, response))
      await this.deps.stores[storage].set(this.profileName, JSON.stringify(refreshed)).catch((err: unknown) => {
        this.warn(`Could not save the refreshed login (${(err as Error).message}). Run \`seiton auth login\` again.`)
      })
      return refreshed.accessToken
    })
  }

  client(token: string | null | ApiClientOptions['getToken'], proxyAuth = this.proxyAuth, baseUrl = this.baseUrl): ApiClient {
    return new ApiClient({
      baseUrl,
      getToken: typeof token === 'function' ? token : async () => token,
      proxyAuth,
      env: this.deps.env,
      deps: this.deps,
      log: (message) => {
        if (this.verbose) this.deps.stderr(message)
      },
    })
  }

  async authenticatedClient(): Promise<ApiClient> {
    return (await this.session()).client
  }

  async session(): Promise<{ client: ApiClient; source: TokenSource }> {
    // キーチェーンを何度も読まないよう使い回し、拒否されたときだけ更新する
    let token = await this.token()
    const client = this.client(async (rejected) => {
      if (rejected !== null && token.refreshable) {
        const latest = await this.token(rejected)
        // API トークンは発行元が分からないため、途中で入れ替わっていたら使わない
        if (latest.refreshable) token = latest
      }
      return token.value
    })
    return { client, source: token.source }
  }

  print(body: unknown, list?: ListView): void {
    if (this.options.quiet) return
    const format = this.options.format ?? (this.deps.isTTY ? 'table' : 'json')
    const text = formatOutput(body, format, list)
    // 空の一覧の ndjson は 0 行なので、空行も出さない
    if (text) this.deps.stdout(text)
    const hint = list && format !== 'json' ? moreResultsHint(body) : null
    if (hint) this.deps.stderr(hint)
  }

  warn = (message: string): void => {
    this.deps.stderr(`warning: ${message}`)
  }
}

function assertTokenFormat(value: string, source: string): string {
  if (!isBearerTokenFormat(value)) {
    throw usageError(`${source} is not a seiton API token (it must start with "seiton_pat_").`)
  }
  return value
}
