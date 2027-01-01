import type { Client } from '@1password/sdk'

/**
 * Service Account トークンによる 1Password への接続（spec-integration-1password.md §5.3）。
 * 接続時の確認（web）とスキャン（scanner）で、同じ検証と同じエラーの文言を使う。
 */

export type OnePasswordConnectionErrorCode = 'INVALID_TOKEN' | 'RATE_LIMITED' | 'UNAVAILABLE'

const ERROR_MESSAGES: Record<OnePasswordConnectionErrorCode, string> = {
  INVALID_TOKEN:
    'Service Account トークンが無効なため、1Password に接続できません。1Password でトークンが再発行・取り消しされていないかを確認し、有効なトークンを登録してください',
  RATE_LIMITED: '1Password の回数制限に達したため、接続できませんでした。時間をおいてやり直してください',
  UNAVAILABLE:
    '1Password に接続できませんでした。時間をおいてやり直してください。続く場合は、seiton から 1Password への通信と、Service Account トークンの状態を確認してください',
}

/** message は画面とスキャン履歴にそのまま出す。SDK のエラーは cause に残す */
export class OnePasswordConnectionError extends Error {
  constructor(
    public readonly code: OnePasswordConnectionErrorCode,
    options?: ErrorOptions,
  ) {
    super(ERROR_MESSAGES[code], options)
    this.name = 'OnePasswordConnectionError'
  }
}

/**
 * トークンが原因と言い切れる SDK のエラー。SDK は型で区別できるエラーを返さないため、文言で見分ける。
 * 「authentication error:」は通信の失敗や 5xx にも付くため、判定に使わない
 */
const INVALID_TOKEN_PATTERNS = [
  /invalid service account token/i,
  /bad service account token/i,
  // 古いトークン。トークン内の Secret Key が、1Password に登録されているものと一致しない
  /secret key from lookup response did not match/i,
  /invalid user auth parameters within token/i,
  /you are not authenticated/i,
  /you don't have the right permissions/i,
]

function classify(err: unknown): OnePasswordConnectionErrorCode {
  const message = err instanceof Error ? err.message : String(err)
  if (INVALID_TOKEN_PATTERNS.some((pattern) => pattern.test(message))) return 'INVALID_TOKEN'
  if (/rate limit exceeded/i.test(message)) return 'RATE_LIMITED'
  return 'UNAVAILABLE'
}

const ONEPASSWORD_HOST = /^(?:[a-z0-9-]+\.)+1password\.(?:com|ca|eu)$/i

/**
 * トークンに埋め込まれた接続先が 1Password のドメインか。
 * SDK は接続先を検証せずにリクエストを送るため、細工したトークンで内部のアドレスに接続させられる（SSRF）
 */
function hasOnePasswordHost(token: string): boolean {
  try {
    const payload: unknown = JSON.parse(Buffer.from(token.replace(/^ops_/, ''), 'base64url').toString('utf8'))
    const address = (payload as { signInAddress?: unknown } | null)?.signInAddress
    return typeof address === 'string' && ONEPASSWORD_HOST.test(address)
  } catch {
    return false
  }
}

const CONNECT_TIMEOUT_MS = 15_000

/**
 * トークンで認証した SDK クライアントを作る。認証の通信はここで行われるため、
 * 成功すればトークンが有効だと分かる。失敗は OnePasswordConnectionError を投げる
 */
export async function connectOnePassword(serviceAccountToken: string): Promise<Client> {
  if (!hasOnePasswordHost(serviceAccountToken)) throw new OnePasswordConnectionError('INVALID_TOKEN')

  let timer: NodeJS.Timeout | undefined
  try {
    // SDK は WASM コアを含むため、起動を重くしないよう使うときに読み込む
    const { createClient } = await import('@1password/sdk')
    return await Promise.race([
      createClient({ auth: serviceAccountToken, integrationName: 'seiton', integrationVersion: '1.0.0' }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('1Password connection timed out')), CONNECT_TIMEOUT_MS)
      }),
    ])
  } catch (err) {
    throw new OnePasswordConnectionError(classify(err), { cause: err })
  } finally {
    clearTimeout(timer)
  }
}
