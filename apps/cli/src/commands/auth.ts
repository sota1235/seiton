import { Option, type Command } from 'commander'
import { z } from 'zod'
import { isApiTokenFormat } from '@seiton/shared/api-token'
import { parseResponse } from '../api-client'
import { waitForApproval } from '../browser-login'
import { PROXY_AUTH_MODES, saveProfile, type Profile, type ProxyAuth, type ProxyAuthMode } from '../config'
import { CliContext, type CliDeps } from '../context'
import { CliError, EXIT_CODES, usageError } from '../errors'
import { issuedLoginSchema, parseLoginTokens, toLoginTokens, withTokenLock, type LoginTokens } from '../login-token'
import { saveToken, type TokenStorage } from '../token-store'

const meSchema = z.object({ token: z.object({ name: z.string(), scope: z.string(), expiresAt: z.string() }) })

type LoginOptions = {
  withToken?: boolean
  browser: boolean
  storage: TokenStorage
  proxyAuth?: ProxyAuthMode
  proxyServiceAccount?: string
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

type SavedLogin = { tokens: LoginTokens; name: string; proxyAuth: ProxyAuth }

/** 保存済みのブラウザログイン。消したり上書きしたりする前に読んでおく。--with-token で保存したものなら null */
async function readSavedLogin({ deps, profile, profileName, warn }: CliContext): Promise<SavedLogin | null> {
  if (!profile?.token) return null
  const { storage, name } = profile.token
  try {
    const stored = await deps.stores[storage].get(profileName)
    const tokens = stored ? parseLoginTokens(stored) : null
    return tokens && { tokens, name, proxyAuth: profile.proxyAuth ?? { mode: 'none' } }
  } catch (err) {
    // 読めなくてもログインとログアウトは続け、失効できないことだけを伝える
    warn(`The previous token "${name}" could not be read (${(err as Error).message}). ${revokeHint(profile.baseUrl)}`)
    return null
  }
}

const revokeHint = (baseUrl: string) => `If you no longer use it, revoke it at ${baseUrl}/settings/api-tokens.`

/** 使わなくなったログインをサーバー側で失効する。失敗しても、手元のログイン・ログアウトは取り消さない */
async function revokeLogin(ctx: CliContext, { tokens, name, proxyAuth }: SavedLogin): Promise<boolean> {
  try {
    await ctx
      .client(null, proxyAuth, tokens.baseUrl)
      .request('/api/cli/auth/revoke', { method: 'POST', body: { refreshToken: tokens.refreshToken } })
    return true
  } catch (err) {
    ctx.warn(`The login "${name}" could not be revoked (${(err as Error).message}). ${revokeHint(tokens.baseUrl)}`)
    return false
  }
}

async function login(ctx: CliContext, options: LoginOptions): Promise<void> {
  const { deps, baseUrl } = ctx
  let proxyAuth = resolveProxyAuth(options, ctx.proxyAuth)
  const previousLogin = await readSavedLogin(ctx)

  const save = (value: string, token: Omit<NonNullable<Profile['token']>, 'storage'>) =>
    withTokenLock(deps, async () => {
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
      await saveProfile(deps.env, ctx.profileName, { baseUrl, proxyAuth, token: { storage, ...token } })
    })

  let value: string
  if (options.withToken) {
    value = (await deps.readStdin()).trim()
    if (!isApiTokenFormat(value)) {
      throw usageError('The value on stdin is not a seiton API token (it must start with "seiton_pat_").')
    }
    // 使えないトークンを保存しないよう、先に確かめる
    const { token } = parseResponse(meSchema, await ctx.client(value, proxyAuth).request('/api/me'))
    const { name, scope, expiresAt } = token
    await save(value, { name, scope, expiresAt, identifierHint: value.slice(-4) })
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
    const issued = parseResponse(
      issuedLoginSchema,
      await ctx.client(null, proxyAuth).request('/api/cli/auth/exchange', { method: 'POST', body: { code, codeVerifier } }),
    )
    value = issued.accessToken
    const tokens = toLoginTokens(baseUrl, issued)
    const { name, scope } = issued.token
    // 値を受け取れるのはこの 1 回だけなので、他の通信より先に保存する
    await save(JSON.stringify(tokens), { name, scope }).catch(async (err: unknown) => {
      await revokeLogin(ctx, { tokens, name, proxyAuth })
      throw err
    })
  }

  // 新しいトークンを保存できたので、置き換えた古いログインを失効する
  if (previousLogin) {
    // 同じサーバーなら、プロキシの設定は今回使えたものに合わせる
    await revokeLogin(ctx, previousLogin.tokens.baseUrl === baseUrl ? { ...previousLogin, proxyAuth } : previousLogin)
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
  const { token, ...rest } = profile
  const savedLogin = await withTokenLock(deps, async () => {
    const saved = await readSavedLogin(ctx)
    try {
      await deps.stores[token.storage].delete(ctx.profileName)
    } catch (err) {
      throw new CliError('CONFIG', `Cannot delete the saved token: ${(err as Error).message}`, EXIT_CODES.CONNECTION)
    }
    await saveProfile(deps.env, ctx.profileName, rest)
    return saved
  })
  if (savedLogin) {
    ctx.print({ loggedOut: true, revoked: await revokeLogin(ctx, savedLogin) })
    return
  }
  deps.stderr(
    `The token "${token.name}" was removed from this machine but was not revoked, because it may be in use elsewhere. ${revokeHint(profile.baseUrl)}`,
  )
  ctx.print({ loggedOut: true, revoked: false })
}

async function status(ctx: CliContext): Promise<void> {
  const { client, source } = await ctx.session()
  const me = await client.request('/api/me')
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
    .description('Remove the saved token from this machine, and revoke it if it came from a browser login')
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
