import { Option, type Command } from 'commander'
import { z } from 'zod'
import { waitForApproval } from '../browser-login'
import { PROXY_AUTH_MODES, saveProfile, type ProxyAuth, type ProxyAuthMode } from '../config'
import { assertTokenFormat, CliContext, type CliDeps } from '../context'
import { CliError, EXIT_CODES, usageError } from '../errors'
import { saveToken, type TokenStorage } from '../token-store'

const tokenInfoSchema = z.object({ name: z.string(), scope: z.string(), expiresAt: z.string() })
const exchangeSchema = z.object({ token: tokenInfoSchema, value: z.string() })
const meSchema = z.object({ token: tokenInfoSchema }).passthrough()

type LoginOptions = {
  withToken?: boolean
  browser: boolean
  storage: TokenStorage
  proxyAuth?: ProxyAuthMode
  proxyServiceAccount?: string
}

function parseResponse<S extends z.ZodTypeAny>(schema: S, body: unknown): z.output<S> {
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new CliError('SERVER', 'The server returned an unexpected response. Update the CLI.', EXIT_CODES.FAILURE)
  }
  return parsed.data as z.output<S>
}

function resolveProxyAuth(options: LoginOptions, current: ProxyAuth): ProxyAuth {
  const mode = options.proxyAuth ?? current.mode
  if (mode !== 'gcp-iap-self-signed-jwt') {
    if (options.proxyServiceAccount) {
      throw usageError('--proxy-service-account requires --proxy-auth gcp-iap-self-signed-jwt.')
    }
    return { mode }
  }
  const serviceAccount = options.proxyServiceAccount ?? current.serviceAccount
  if (!serviceAccount) throw usageError('--proxy-auth gcp-iap-self-signed-jwt requires --proxy-service-account.')
  return { mode, serviceAccount }
}

type SavedLogin = { value: string | null; name: string; baseUrl: string; proxyAuth: ProxyAuth }

/** 保存済みのログイン。消したり上書きしたりする前に読んでおく。CLI が発行したものでなければ null */
async function readIssuedLogin({ deps, profile, profileName }: CliContext): Promise<SavedLogin | null> {
  if (!profile?.token?.issuedByLogin) return null
  const { storage, name } = profile.token
  // 読めなくてもログインとログアウトは続け、失効できなかったことだけを伝える
  const value = await deps.stores[storage].get(profileName).catch(() => null)
  return { value, name, baseUrl: profile.baseUrl, proxyAuth: profile.proxyAuth ?? { mode: 'none' } }
}

/** すでに使えないトークンのエラー。失効の目的は果たせている */
const DEAD_TOKEN_CODES = ['TOKEN_INVALID', 'TOKEN_EXPIRED', 'TOKEN_REVOKED']

/** 使わなくなったトークンをサーバー側で失効する。失敗しても、手元のログイン・ログアウトは取り消さない */
async function revokeLogin(ctx: CliContext, { value, name, baseUrl, proxyAuth }: SavedLogin): Promise<boolean> {
  try {
    if (!value) throw new Error('its value could not be read')
    await ctx.client(value, proxyAuth, baseUrl).request('/api/me/token', { method: 'DELETE' })
    return true
  } catch (err) {
    if (err instanceof CliError && DEAD_TOKEN_CODES.includes(err.code)) return true
    ctx.warn(
      `The token "${name}" could not be revoked and may still be valid (${(err as Error).message}). Revoke it at ${baseUrl}/settings/api-tokens.`,
    )
    return false
  }
}

async function login(ctx: CliContext, options: LoginOptions): Promise<void> {
  const { deps, baseUrl } = ctx
  let proxyAuth = resolveProxyAuth(options, ctx.proxyAuth)
  const previousLogin = await readIssuedLogin(ctx)

  const save = async (value: string, token: z.infer<typeof tokenInfoSchema>) => {
    // 途中で失敗しても、新しいトークンが前の接続先と組み合わさって送られないよう、先に接続先だけを書き換える
    await saveProfile(deps.env, ctx.profileName, { baseUrl, proxyAuth })
    const storage = await saveToken(deps.stores, ctx.profileName, value, options.storage, ctx.warn)
    // 保管先を変えて再ログインしたときに、前の保管先に古いトークンを残さない
    const previous = ctx.profile?.token?.storage
    if (previous && previous !== storage) {
      await deps.stores[previous].delete(ctx.profileName).catch(() => {
        ctx.warn(`Could not delete the previous token from the ${previous} storage.`)
      })
    }
    await saveProfile(deps.env, ctx.profileName, {
      baseUrl,
      proxyAuth,
      token: {
        storage,
        name: token.name,
        identifierHint: value.slice(-4),
        scope: token.scope,
        expiresAt: token.expiresAt,
        // 発行済みのトークンを --with-token で渡し直しても、CLI が発行したことは変わらない
        issuedByLogin: !options.withToken || value === previousLogin?.value,
      },
    })
  }

  let value: string
  if (options.withToken) {
    value = assertTokenFormat((await deps.readStdin()).trim(), 'The value on stdin')
    // 使えないトークンを保存しないよう、先に確かめる
    const { token } = parseResponse(meSchema, await ctx.client(value, proxyAuth).request('/api/me'))
    await save(value, token)
  } else {
    const approval = await waitForApproval(baseUrl, (url) => {
      deps.stderr(`Approve the login in your browser:\n  ${url}\nWaiting for approval...`)
      if (options.browser) deps.openBrowser(url)
    })
    const { code, codeVerifier, iapServiceAccount } = approval
    // フラグと static は利用者が決めたものなので優先する。保存済みのサービスアカウントは、
    // 管理者が変更したときに追随できるよう、サーバーから渡されたもので置き換える
    if (iapServiceAccount && !options.proxyAuth && !options.proxyServiceAccount && proxyAuth.mode !== 'static') {
      proxyAuth = { mode: 'gcp-iap-self-signed-jwt', serviceAccount: iapServiceAccount }
      deps.stderr(`This seiton is behind Cloud IAP. Passing it as ${iapServiceAccount} (uses your gcloud login).`)
    }
    // 交換するとトークンが発行されるため、設定ファイルに書けることを先に確かめる
    await saveProfile(deps.env, ctx.profileName, ctx.profile ?? { baseUrl, proxyAuth })
    const exchanged = parseResponse(
      exchangeSchema,
      await ctx.client(null, proxyAuth).request('/api/cli/auth/exchange', { method: 'POST', body: { code, codeVerifier } }),
    )
    value = exchanged.value
    // 値を受け取れるのはこの 1 回だけなので、他の通信より先に保存する
    await save(value, exchanged.token).catch((err: unknown) => {
      ctx.warn(
        `The token "${exchanged.token.name}" was issued but could not be saved. Revoke it at ${baseUrl}/settings/api-tokens.`,
      )
      throw err
    })
  }

  // 新しいトークンを保存できたので、置き換えた古いトークンを失効する
  if (previousLogin && previousLogin.value !== value) {
    // 同じサーバーなら、プロキシの設定は今回使えたものに合わせる
    await revokeLogin(ctx, previousLogin.baseUrl === baseUrl ? { ...previousLogin, proxyAuth } : previousLogin)
  }

  if (deps.env['SEITON_TOKEN']) {
    ctx.warn('SEITON_TOKEN is set and takes precedence over the token you just saved.')
  }
  ctx.print(await ctx.client(value, proxyAuth).request('/api/me'))
}

async function logout(ctx: CliContext): Promise<void> {
  const { profile, deps } = ctx
  if (!profile?.token) {
    ctx.print({ loggedOut: false, revoked: false })
    return
  }
  const issued = await readIssuedLogin(ctx)
  try {
    await deps.stores[profile.token.storage].delete(ctx.profileName)
  } catch (err) {
    throw new CliError(
      'CONFIG',
      `Cannot delete the saved token: ${(err as Error).message}`,
      EXIT_CODES.CONNECTION,
    )
  }
  const { token, ...rest } = profile
  await saveProfile(deps.env, ctx.profileName, rest)
  if (issued) {
    ctx.print({ loggedOut: true, revoked: await revokeLogin(ctx, issued) })
    return
  }
  deps.stderr(
    `The token "${token.name}" was removed from this machine but is still valid, because it may be in use elsewhere. Revoke it at ${profile.baseUrl}/settings/api-tokens.`,
  )
  ctx.print({ loggedOut: true, revoked: false })
}

async function status(ctx: CliContext): Promise<void> {
  const { value, source } = await ctx.token()
  const me = await ctx.client(value).request('/api/me')
  ctx.print({
    profile: ctx.profileName,
    baseUrl: ctx.baseUrl,
    tokenSource: source,
    proxyAuth: ctx.proxyAuth,
    ...(me as Record<string, unknown>),
  })
}

export function registerAuthCommands(program: Command, deps: CliDeps): void {
  const auth = program.command('auth').description('Log in to seiton and check the login state')
  // 黙って実際にログイン・ログアウトしないようにする
  auth.hook('preAction', (_auth, action) => {
    if (action.optsWithGlobals()['dryRun']) throw usageError('--dry-run is not supported by auth commands.')
  })

  auth
    .command('login')
    .description('Log in by approving in the browser, or save an existing API token with --with-token')
    .option('--with-token', 'read an API token from stdin instead of using the browser')
    .option('--no-browser', 'print the URL without opening a browser')
    .addOption(
      new Option('--storage <where>', 'where to save the token').choices(['keyring', 'file']).default('keyring'),
    )
    .addOption(
      new Option('--proxy-auth <mode>', 'how to pass the proxy in front of seiton').choices(PROXY_AUTH_MODES),
    )
    .option('--proxy-service-account <email>', 'service account used by gcp-iap-self-signed-jwt')
    .action(async (options: LoginOptions, command: Command) => {
      await login(await CliContext.create(deps, command), options)
    })

  auth
    .command('logout')
    .description('Remove the saved token from this machine, and revoke it if a browser login issued it')
    .action(async (_options, command: Command) => {
      await logout(await CliContext.create(deps, command))
    })

  auth
    .command('status')
    .description('Show the server, the account and the token in use')
    .action(async (_options, command: Command) => {
      await status(await CliContext.create(deps, command))
    })
}
