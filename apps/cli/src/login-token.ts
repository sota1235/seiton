import { randomUUID } from 'node:crypto'
import { link, mkdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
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
  /** 結果が分からないままの更新があれば、その試行 ID。同じ値を送ると、サーバーがやり直しと見分けられる */
  refreshAttemptId: z.string().optional(),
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

/** 持っている間は HEARTBEAT_MS ごとに更新時刻を書き換えるので、これより古ければ動いていない */
const STALE_LOCK_MS = 2 * 60_000
const HEARTBEAT_MS = 20_000
const LOCK_POLL_MS = 100
const LOCK_NOTICE_MS = 3_000

/** 強制終了したプロセスが残したロックか。同じ端末ならプロセスの有無で、分からなければ経過時間で判断する */
function isAbandoned(content: string, mtimeMs: number): boolean {
  if (Date.now() - mtimeMs > STALE_LOCK_MS) return true
  const [, pid, ...host] = content.split(' ')
  if (!Number(pid) || host.join(' ') !== hostname()) return false
  try {
    process.kill(Number(pid), 0)
    return false
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ESRCH'
  }
}

/** 確かめてから消すまでの間に、ほかのプロセスが作り直したロックを消さないよう、名前を変えてから中身を確かめる */
async function removeAbandoned(file: string, content: string): Promise<void> {
  const taken = `${file}.${randomUUID()}`
  await rename(file, taken).catch(() => {})
  const isExpected = (await readFile(taken, 'utf8').catch(() => content)) === content
  if (!isExpected) await link(taken, file).catch(() => {})
  await rm(taken, { force: true }).catch(() => {})
}

/**
 * 保管したトークンの読み書きを、同じ端末の CLI と MCP サーバーの間で 1 つずつにする。
 * 使用済みのリフレッシュトークンを送ると、サーバーは盗難とみなしてログインを失効する。
 * 保管先のファイルはプロファイルで共用するため、ロックもプロファイルをまたいで 1 つにする。
 * 端末がスリープすると、復帰したときに奪われていることがある。やり直せない操作の前には `assertHeld` で確かめる
 */
export async function withTokenLock<T>({ env, sleep, stderr }: CliDeps, fn: (assertHeld: () => Promise<void>) => Promise<T>): Promise<T> {
  const file = path.join(configDir(env), 'token.lock')
  const owner = `${randomUUID()} ${process.pid} ${hostname()}`
  const startedAt = Date.now()
  let isNoticed = false
  for (;;) {
    const waited = Date.now() - startedAt
    let error: NodeJS.ErrnoException
    try {
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
      await writeFile(file, owner, { mode: 0o600, flag: 'wx' })
      break
    } catch (err) {
      error = err as NodeJS.ErrnoException
    }
    const held = await stat(file).catch(() => null)
    // Windows では、削除中のファイルを作ろうとすると EPERM になる。続くなら書き込む権限がない
    const isBeingDeleted = error.code === 'EPERM' && process.platform === 'win32' && (held || waited < LOCK_NOTICE_MS)
    if (error.code !== 'EEXIST' && !isBeingDeleted) throw configError(`Cannot write ${file}: ${error.message}`)

    const content = held && (await readFile(file, 'utf8').catch(() => null))
    if (held && content !== null && isAbandoned(content, held.mtimeMs)) {
      await removeAbandoned(file, content)
      continue
    }
    if (!isNoticed && waited > LOCK_NOTICE_MS) {
      isNoticed = true
      stderr('Waiting for another seiton process to finish updating the saved login...')
    }
    await sleep(LOCK_POLL_MS)
  }
  const isOwned = async () => (await readFile(file, 'utf8').catch(() => null)) === owner
  const heartbeat = setInterval(() => {
    const now = new Date()
    utimes(file, now, now).catch(() => {})
  }, HEARTBEAT_MS)
  heartbeat.unref()
  try {
    return await fn(async () => {
      if (!(await isOwned())) throw configError('Another seiton process is updating the saved login. Run the command again.')
    })
  } finally {
    clearInterval(heartbeat)
    // 待っていたプロセスに古いと判断されて奪われていたら、相手のロックを消さない
    if (await isOwned()) await rm(file, { force: true }).catch(() => {})
  }
}
