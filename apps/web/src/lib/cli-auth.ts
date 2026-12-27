import { z } from 'zod'
import { CLI_REFRESH_TOKEN_PREFIX } from '@seiton/shared/api-token'
import { normalizeGCPServiceAccountEmail } from '@seiton/shared/gcp-service-account-email'

/**
 * CLI のブラウザログイン（docs/specs/spec-cli.md §5.4）の入力検証とリダイレクト先の組み立て。
 */

/** PKCE（S256）の code_challenge。SHA-256 の base64url は 43 文字 */
export const codeChallengeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)

/** `/cli/authorize` のクエリ。CLI が生成する */
export const cliAuthorizeQuerySchema = z.object({
  port: z.string().regex(/^\d{1,5}$/).transform(Number).pipe(z.number().min(1024).max(65535)),
  state: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
  code_challenge: codeChallengeSchema,
  // リフレッシュトークンを扱えない CLI 0.1.0 は送ってこない。使えないログインを作らせないよう、承認の前に止める
  v: z.literal('2'),
})

export const cliExchangeSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  // RFC 7636 §4.1
  codeVerifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
})

export const cliRefreshTokenSchema = z.object({
  refreshToken: z.string().startsWith(CLI_REFRESH_TOKEN_PREFIX).max(200),
})
/** 試行 ID は、CLI が更新のたびに作る 32 バイトの乱数（base64url） */
export const cliRefreshSchema = cliRefreshTokenSchema.extend({ attemptId: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })

/**
 * seiton が Cloud IAP の内側にあるとき、CLI が IAP を通過するために使うサービスアカウント。
 * 承認画面はブラウザで IAP を通過した人だけが開けるため、ここから CLI に渡せば利用者が指定しなくて済む。
 * IAP を使わない環境では未設定にする
 */
export function cliIapServiceAccount(env: Record<string, string | undefined> = process.env): string | null {
  const value = env['CLI_IAP_SERVICE_ACCOUNT']?.trim()
  if (!value) return null
  const email = normalizeGCPServiceAccountEmail(value)
  if (!email) console.error('CLI_IAP_SERVICE_ACCOUNT is not a service account email. Ignoring it.')
  return email
}

/**
 * CLI が待ち受けている URL。コードを第三者のサーバーに渡さないよう、
 * ホストは 127.0.0.1 に固定し、CLI からはポート番号だけを受け取る
 */
export function cliCallbackUrl(
  port: number,
  params: { state: string } & ({ code: string; iap_service_account?: string } | { error: 'access_denied' }),
): string {
  return `http://127.0.0.1:${port}/callback?${new URLSearchParams(params)}`
}
