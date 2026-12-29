import { exec } from 'node:child_process'
import { homedir } from 'node:os'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { Env, ProxyAuth } from './config'
import { CliError, configError, EXIT_CODES } from './errors'

/** seiton の前段にあるプロキシ（Cloud IAP 等）を通過するための資格情報（docs/specs/spec-cli.md §5.3） */

const JWT_LIFETIME_SECONDS = 3600
/** 発行したトークンを使い回す時間。期限の 5 分前に取り直す */
export const PROXY_TOKEN_REUSE_MS = (JWT_LIFETIME_SECONDS - 5 * 60) * 1000
const REQUEST_TIMEOUT_MS = 30_000

export const proxyAuthError = (message: string) => new CliError('PROXY_AUTH', message, EXIT_CODES.CONNECTION)

export type ProxyAuthDeps = {
  fetch: typeof fetch
  gcloudAccessToken: () => Promise<string>
}

export async function gcloudAccessToken(): Promise<string> {
  try {
    const { stdout } = await promisify(exec)('gcloud auth print-access-token', {
      // Windows は PATH より先に作業ディレクトリから探すため、そこに置かれた gcloud.cmd を実行しないようにする
      ...(process.platform === 'win32' ? { cwd: homedir() } : {}),
    })
    return stdout.trim()
  } catch {
    throw proxyAuthError('Cannot get a Google Cloud access token. Install gcloud and run `gcloud auth login`.')
  }
}

/**
 * サービスアカウントの self-signed JWT を発行する。
 * IAP は `aud` にリクエストの完全な URL（クエリを除く）との一致を要求するため、URL ごとに発行する
 */
async function signIapJwt(serviceAccount: string, audience: string, deps: ProxyAuthDeps): Promise<string> {
  const accessToken = await deps.gcloudAccessToken()
  const iat = Math.floor(Date.now() / 1000)
  const payload = JSON.stringify({
    iss: serviceAccount,
    sub: serviceAccount,
    aud: audience,
    iat,
    exp: iat + JWT_LIFETIME_SECONDS,
  })
  const res = await deps
    .fetch(
      `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(serviceAccount)}:signJwt`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ payload }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    )
    .catch(() => {
      throw proxyAuthError('Cannot reach iamcredentials.googleapis.com to sign the proxy token.')
    })
  const parsed = z.object({ signedJwt: z.string() }).safeParse(await res.json().catch(() => null))
  if (!res.ok || !parsed.success) {
    throw proxyAuthError(
      `Cannot sign the proxy token as ${serviceAccount} (HTTP ${res.status}). ` +
        'Check that you have roles/iam.serviceAccountTokenCreator on it.',
    )
  }
  return parsed.data.signedJwt
}

/** Proxy-Authorization に載せる値を返す。プロキシを使わない設定なら null */
export async function proxyAuthorization(
  proxyAuth: ProxyAuth,
  audience: string,
  env: Env,
  deps: ProxyAuthDeps,
): Promise<string | null> {
  switch (proxyAuth.mode) {
    case 'none':
      return null
    case 'static': {
      const token = env['SEITON_PROXY_TOKEN']
      if (!token) throw configError('proxyAuth.mode is "static" but SEITON_PROXY_TOKEN is not set.')
      return `Bearer ${token}`
    }
    case 'gcp-iap-self-signed-jwt': {
      if (!proxyAuth.serviceAccount) {
        throw configError(
          'proxyAuth.serviceAccount is not set. Run `seiton auth login --proxy-auth gcp-iap-self-signed-jwt --proxy-service-account <email>`.',
        )
      }
      return `Bearer ${await signIapJwt(proxyAuth.serviceAccount, audience, deps)}`
    }
  }
}
