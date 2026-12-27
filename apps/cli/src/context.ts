import type { Command } from 'commander'
import { isApiTokenFormat } from '@seiton/shared/api-token'
import { ApiClient } from './api-client'
import { assertProfileName, loadProfile, normalizeBaseUrl, type Env, type Profile, type ProxyAuth } from './config'
import { notLoggedInError, usageError } from './errors'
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

  async token(): Promise<{ value: string; source: TokenSource }> {
    const fromEnv = this.deps.env['SEITON_TOKEN']
    if (fromEnv) {
      return { value: assertTokenFormat(fromEnv.trim(), 'SEITON_TOKEN'), source: 'env' }
    }

    const saved = this.profile?.token
    if (!saved) throw notLoggedInError('Not logged in. Run `seiton auth login` (or set SEITON_TOKEN).')
    // 保存したトークンを、発行元と違うサーバーに送らない
    if (this.baseUrl !== this.profile?.baseUrl) {
      throw notLoggedInError(
        `The saved token is for ${this.profile?.baseUrl}, not ${this.baseUrl}. Log in to it with another --profile.`,
      )
    }
    const value = await readToken(this.deps.stores, this.profileName, saved.storage)
    if (!value) throw notLoggedInError('The saved token is gone. Run `seiton auth login`.')
    return { value, source: saved.storage }
  }

  client(token: string | null, proxyAuth = this.proxyAuth, baseUrl = this.baseUrl): ApiClient {
    return new ApiClient({
      baseUrl,
      token,
      proxyAuth,
      env: this.deps.env,
      deps: this.deps,
      log: (message) => {
        if (this.verbose) this.deps.stderr(message)
      },
    })
  }

  async authenticatedClient(): Promise<ApiClient> {
    return this.client((await this.token()).value)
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

export function assertTokenFormat(value: string, source: string): string {
  if (!isApiTokenFormat(value)) {
    throw usageError(`${source} is not a seiton API token (it must start with "seiton_pat_").`)
  }
  return value
}
