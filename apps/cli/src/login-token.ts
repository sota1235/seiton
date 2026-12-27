import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { configDir } from './config'
import type { CliDeps } from './context'
import { CliError, configError } from './errors'

/**
 * ブラウザログインのトークン（docs/specs/spec-cli.md §5.6）。
 * 短命なアクセストークンと、それを更新するリフレッシュトークンを 1 組で保管する。
 */

/** サーバーが発行した 1 組。期限は、手元の時計がずれていても使えるよう残り秒数で受け取る */
export const issuedLoginSchema = z.object({
  token: z.object({ name: z.string(), scope: z.string() }),
  accessToken: z.string(),
  expiresIn: z.number(),
  refreshToken: z.string(),
})

const loginTokensSchema = z.object({
  /** 発行元。設定ファイルの接続先と食い違っても、別のサーバーに送らないよう一緒に保管する */
  baseUrl: z.string(),
  accessToken: z.string(),
  accessExpiresAt: z.number(),
  refreshToken: z.string(),
})
export type LoginTokens = z.infer<typeof loginTokensSchema>

export function toLoginTokens(baseUrl: string, issued: z.infer<typeof issuedLoginSchema>): LoginTokens {
  const { accessToken, expiresIn, refreshToken } = issued
  return { baseUrl, accessToken, accessExpiresAt: Date.now() + expiresIn * 1000, refreshToken }
}

/** 保管先の値を読む。--with-token で保存した API トークンなど、ログインでなければ null */
export function parseLoginTokens(stored: string): LoginTokens | null {
  if (!stored.startsWith('{')) return null
  try {
    return loginTokensSchema.parse(JSON.parse(stored))
  } catch {
    // 中身に秘密が含まれるため、解析エラーの詳細は出さない
    throw configError('The saved login is broken. Run `seiton auth login`.')
  }
}

/** 送信中に切れないよう、期限より少し早く更新する */
const REFRESH_BEFORE_MS = 60_000

/** `rejected` はサーバーに拒否されたアクセストークン。期限内に見えても使わない */
export const isUsable = (tokens: LoginTokens, rejected: string | null) =>
  tokens.accessToken !== rejected && tokens.accessExpiresAt - Date.now() > REFRESH_BEFORE_MS

/** 更新し直せば通る可能性がある拒否か。ほかのプロセスが更新すると、古いアクセストークンは TOKEN_INVALID になる */
export const isStaleToken = (err: unknown) =>
  err instanceof CliError && (err.code === 'TOKEN_EXPIRED' || err.code === 'TOKEN_INVALID')

/** 通信の時間切れ（30 秒）とやり直しを含めても、更新がこれより長くかかることはない */
const STALE_LOCK_MS = 2 * 60_000
const LOCK_POLL_MS = 100

/**
 * 保管したトークンの読み書きを、同じ端末の CLI と MCP サーバーの間で 1 つずつにする。
 * 同じリフレッシュトークンが 2 回使われると、サーバーは盗難とみなしてログインを失効する。
 * 保管先のファイルはプロファイルで共用するため、ロックもプロファイルをまたいで 1 つにする
 */
export async function withTokenLock<T>({ env, sleep }: CliDeps, fn: () => Promise<T>): Promise<T> {
  const file = path.join(configDir(env), 'token.lock')
  const owner = randomUUID()
  for (;;) {
    try {
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
      await writeFile(file, owner, { mode: 0o600, flag: 'wx' })
      break
    } catch (err) {
      const { code, message } = err as NodeJS.ErrnoException
      // Windows では、削除中のファイルを作ろうとすると EPERM になる
      const isHeld = code === 'EEXIST' || (code === 'EPERM' && process.platform === 'win32')
      if (!isHeld) throw configError(`Cannot write ${file}: ${message}`)
    }
    const held = await stat(file).catch(() => null)
    // 途中で強制終了したプロセスが残したもの
    if (held && Date.now() - held.mtimeMs > STALE_LOCK_MS) await rm(file, { force: true })
    else await sleep(LOCK_POLL_MS)
  }
  try {
    return await fn()
  } finally {
    // 待っていたプロセスに古いと判断されて奪われていたら、相手のロックを消さない
    if ((await readFile(file, 'utf8').catch(() => null)) === owner) await rm(file, { force: true }).catch(() => {})
  }
}
