import path from 'node:path'
import { z } from 'zod'
import { configDir, isReadableByOthers, readJsonFile, writePrivateJsonFile, type Env } from './config'
import { configError } from './errors'

/** API トークンの値の保管（docs/specs/spec-cli.md §5.5）。既定は OS のキーチェーン */

const KEYRING_SERVICE = 'seiton-cli'
const credentialsSchema = z.object({ tokens: z.record(z.string(), z.string()) })

export type TokenStorage = 'keyring' | 'file'

export type TokenStore = {
  get: (profile: string) => Promise<string | null>
  set: (profile: string, value: string) => Promise<void>
  delete: (profile: string) => Promise<void>
}

export function keyringStore(): TokenStore {
  const open = async (profile: string) => {
    // ネイティブモジュールが無い環境でも他の保管先を使えるよう、必要になってから読み込む
    const { AsyncEntry } = await import('@napi-rs/keyring')
    // Linux の既定ではカーネルの keyutils に落ちることがあり、再起動でトークンが消えるため固定する
    return new AsyncEntry(KEYRING_SERVICE, profile, { linux: { store: 'secret-service' } })
  }
  return {
    get: async (profile) => (await open(profile)).getPassword(),
    set: async (profile, value) => (await open(profile)).setPassword(value),
    delete: async (profile) => {
      await (await open(profile)).deletePassword()
    },
  }
}

export function fileStore(env: Env, warn: (message: string) => void): TokenStore {
  const file = path.join(configDir(env), 'credentials.json')
  const read = async () => new Map(Object.entries((await readJsonFile(file, credentialsSchema))?.tokens ?? {}))
  const write = (tokens: Map<string, string>) =>
    writePrivateJsonFile(file, { tokens: Object.fromEntries(tokens) })

  return {
    get: async (profile) => {
      if (await isReadableByOthers(file)) {
        warn(`${file} is readable by other users. Run: chmod 600 ${file}`)
      }
      return (await read()).get(profile) ?? null
    },
    set: async (profile, value) => write((await read()).set(profile, value)),
    delete: async (profile) => {
      const tokens = await read()
      if (tokens.delete(profile)) await write(tokens)
    },
  }
}

export type TokenStores = Record<TokenStorage, TokenStore>

/** トークンを保存し、実際の保管先を返す。キーチェーンが使えなければ警告してファイルに保存する */
export async function saveToken(
  stores: TokenStores,
  profile: string,
  value: string,
  preferred: TokenStorage,
  warn: (message: string) => void,
): Promise<TokenStorage> {
  if (preferred === 'keyring') {
    try {
      await stores.keyring.set(profile, value)
      return 'keyring'
    } catch (err) {
      warn(
        `The OS keychain is not available (${(err as Error).message}). ` +
          'Saving the token to credentials.json instead; any program running as you can read it.',
      )
    }
  }
  await stores.file.set(profile, value)
  return 'file'
}

export async function readToken(stores: TokenStores, profile: string, storage: TokenStorage): Promise<string | null> {
  try {
    return await stores[storage].get(profile)
  } catch (err) {
    if (storage === 'file') throw err
    throw configError(
      `Cannot read the token from the OS keychain: ${(err as Error).message}. ` +
        'Unlock it, or run `seiton auth login --storage file`.',
    )
  }
}
