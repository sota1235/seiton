import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { configError, usageError } from './errors'

/**
 * 設定ファイル（docs/specs/spec-cli.md §5.5）。
 * 秘密でない情報だけを config.json に置き、トークンの値は token-store.ts が扱う
 */

export const PROXY_AUTH_MODES = ['none', 'gcp-iap-self-signed-jwt', 'static'] as const
export type ProxyAuthMode = (typeof PROXY_AUTH_MODES)[number]

const proxyAuthSchema = z.object({
  mode: z.enum(PROXY_AUTH_MODES),
  /** gcp-iap-self-signed-jwt で JWT の署名に使うサービスアカウント */
  serviceAccount: z.string().optional(),
})
export type ProxyAuth = z.infer<typeof proxyAuthSchema>

const profileSchema = z.object({
  baseUrl: z.string(),
  proxyAuth: proxyAuthSchema.optional(),
  /** 保存済みのトークン。値は含めず、保管先と表示用の情報だけを持つ */
  token: z
    .object({
      storage: z.enum(['keyring', 'file']),
      name: z.string(),
      identifierHint: z.string(),
      scope: z.string(),
      expiresAt: z.string(),
      /**
       * ブラウザログインで発行したトークンか。この端末でしか使われていないと分かるので、不要になったら失効する。
       * --with-token で渡されたものは、CI など別の場所でも使われているかもしれないため失効しない
       */
      issuedByLogin: z.boolean().optional(),
    })
    .optional(),
})
export type Profile = z.infer<typeof profileSchema>

const configSchema = z.object({ profiles: z.record(z.string(), profileSchema) })

export type Env = Record<string, string | undefined>

export function configDir(env: Env): string {
  if (env['SEITON_CONFIG_DIR']) return env['SEITON_CONFIG_DIR']
  return path.join(env['XDG_CONFIG_HOME'] || path.join(homedir(), '.config'), 'seiton')
}

export function assertProfileName(name: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/.test(name)) {
    throw usageError('Invalid profile name. Use letters, digits, ".", "_" and "-" (up to 50 characters).')
  }
  return name
}

/** JSON ファイルを読む。無ければ null */
export async function readJsonFile<S extends z.ZodTypeAny>(file: string, schema: S): Promise<z.output<S> | null> {
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw configError(`Cannot read ${file}: ${(err as Error).message}`)
  }
  try {
    return schema.parse(JSON.parse(raw)) as z.output<S>
  } catch {
    // 中身に秘密が含まれうるため、解析エラーの詳細は出さない
    throw configError(`${file} is broken. Fix or delete it, then run \`seiton auth login\`.`)
  }
}

/** 本人だけが読める JSON ファイルを書く。途中で落ちても壊れたファイルを残さない */
export async function writePrivateJsonFile(file: string, data: unknown): Promise<void> {
  const dir = path.dirname(file)
  const temp = path.join(dir, `.${path.basename(file)}.${randomUUID()}`)
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    await chmod(temp, 0o600)
    await rename(temp, file)
  } catch (err) {
    await rm(temp, { force: true }).catch(() => {})
    throw configError(`Cannot write ${file}: ${(err as Error).message}`)
  }
}

/** 他のユーザーから読めるファイルか（Windows ではパーミッションを判定できないため常に false） */
export async function isReadableByOthers(file: string): Promise<boolean> {
  if (process.platform === 'win32') return false
  const info = await stat(file).catch(() => null)
  return info !== null && (info.mode & 0o077) !== 0
}

const configFile = (env: Env) => path.join(configDir(env), 'config.json')

export async function loadProfile(env: Env, name: string): Promise<Profile | null> {
  const profiles = (await readJsonFile(configFile(env), configSchema))?.profiles ?? {}
  return Object.hasOwn(profiles, name) ? profiles[name]! : null
}

export async function saveProfile(env: Env, name: string, profile: Profile): Promise<void> {
  const config = (await readJsonFile(configFile(env), configSchema)) ?? { profiles: {} }
  await writePrivateJsonFile(configFile(env), { profiles: { ...config.profiles, [name]: profile } })
}

/** 接続先を検証し、オリジンに正規化する。平文の http は自分のマシン宛てだけ許す */
export function normalizeBaseUrl(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw usageError(`Invalid base URL: ${value}. Example: https://seiton.example.com`)
  }
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
    throw usageError('The base URL must use https:// (http:// is allowed only for localhost).')
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw usageError('The base URL must be an origin without a path, for example https://seiton.example.com')
  }
  return url.origin
}
