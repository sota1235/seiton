import { Impersonated } from 'google-auth-library'
import type {
  AnthropicCredentialPayload,
  AnthropicWorkloadIdentityCredentialPayload,
} from '@seiton/credentials-db'
import {
  ANTHROPIC_FEDERATION_RULE_ID_ERROR_MESSAGE,
  ANTHROPIC_IDENTITY_TOKEN_AUDIENCE,
  ANTHROPIC_ORGANIZATION_ID_ERROR_MESSAGE,
  normalizeAnthropicFederationRuleId,
  normalizeAnthropicOrganizationId,
} from '@seiton/shared'
import { normalizeGCPServiceAccountEmail } from '@seiton/shared/gcp-service-account-email'
import { resolveGCPSourceAuthClient } from './gcp-source-auth'
import { logScannerError } from './scanner-error'

/**
 * Anthropic Admin API の認証（docs/specs/spec-anthropic-keyless.md §2）。
 *
 * - admin_api_key: 預かった Admin API Key をそのまま送る
 * - workload_identity: テナント SA の ID トークンを Anthropic の短命トークンに交換して送る
 *
 * ID トークンと交換後のトークンは保存せず、ログにもエラーにも含めない。
 * テナント SA がスキャン対象の組織のものかは、呼び出し元（anthropic.ts）が先に確かめる
 */

/** リクエストのたびに呼び、認証用のヘッダを得る */
export type AnthropicAuth = () => Promise<Record<string, string>>

const TOKEN_URL = 'https://api.anthropic.com/v1/oauth/token'
const TOKEN_TIMEOUT_MS = 30_000

/** Anthropic の公式 SDK と同じ値。Bearer のトークンで API を呼ぶときと、トークンの交換に必要 */
const OAUTH_BETA = 'oauth-2025-04-20'
const FEDERATION_BETA = 'oidc-federation-2026-04-01'

/** 有効期限のこの時間前になったら交換し直す */
const REFRESH_MARGIN_MS = 60_000

export function createAnthropicAuth(credential: AnthropicCredentialPayload): AnthropicAuth {
  if (credential.authMethod === 'workload_identity') return workloadIdentityAuth(credential)
  const headers = { 'x-api-key': credential.adminApiKey }
  return async () => headers
}

function workloadIdentityAuth(credential: AnthropicWorkloadIdentityCredentialPayload): AnthropicAuth {
  let current: { token: string; expiresAt: number } | null = null
  // API キーとワークスペースの一覧を並行して取得するため、交換が重ならないようにする
  let pending: Promise<{ token: string; expiresAt: number }> | null = null

  return async () => {
    if (!current || current.expiresAt - REFRESH_MARGIN_MS <= Date.now()) {
      pending ??= exchangeToken(credential).finally(() => {
        pending = null
      })
      current = await pending
    }
    return { authorization: `Bearer ${current.token}`, 'anthropic-beta': OAUTH_BETA }
  }
}

/** テナント SA の ID トークン。Anthropic は同じトークンを 2 回受け付けないため、交換のたびに取り直す */
async function fetchIdentityToken(serviceAccountEmail: string): Promise<string> {
  const targetPrincipal = normalizeGCPServiceAccountEmail(serviceAccountEmail)
  if (!targetPrincipal) {
    throw new Error('テナントサービスアカウントのメールアドレスが不正です。接続の認証情報を保存し直してください')
  }
  try {
    const impersonated = new Impersonated({
      sourceClient: await resolveGCPSourceAuthClient(),
      targetPrincipal,
    })
    // ルールで email も照合してもらうため、email を含める
    const token = await impersonated.fetchIdToken(ANTHROPIC_IDENTITY_TOKEN_AUDIENCE, { includeEmail: true })
    if (!token) throw new Error('empty ID token')
    return token
  } catch (err) {
    logScannerError('fetching an ID token for Anthropic', err)
    throw new Error(
      'テナントサービスアカウントの ID トークンを取得できませんでした。seiton 側の設定の問題です。seiton の運用者に連絡してください',
    )
  }
}

async function exchangeToken(
  credential: AnthropicWorkloadIdentityCredentialPayload,
): Promise<{ token: string; expiresAt: number }> {
  // credentials DB の値は検証なしで読まれるため、送る前に形を確かめる
  const organizationId = normalizeAnthropicOrganizationId(credential.anthropicOrganizationId)
  if (!organizationId) throw new Error(ANTHROPIC_ORGANIZATION_ID_ERROR_MESSAGE)
  const federationRuleId = normalizeAnthropicFederationRuleId(credential.federationRuleId)
  if (!federationRuleId) throw new Error(ANTHROPIC_FEDERATION_RULE_ID_ERROR_MESSAGE)

  const assertion = await fetchIdentityToken(credential.serviceAccountEmail)

  let response: Response
  try {
    response = await fetch(TOKEN_URL, {
      method: 'POST',
      // ID トークンを別のホストへ送らない
      redirect: 'manual',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'anthropic-beta': `${OAUTH_BETA},${FEDERATION_BETA}`,
      },
      body: JSON.stringify({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
        organization_id: organizationId,
        federation_rule_id: federationRuleId,
      }),
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    })
  } catch (err) {
    logScannerError('exchanging a token with Anthropic', err)
    throw new Error('Anthropic に接続できませんでした。時間をおいてスキャンし直してください')
  }

  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new Error(exchangeErrorMessage(response.status, body))

  const { access_token: token, expires_in: expiresIn } = (body ?? {}) as {
    access_token?: unknown
    expires_in?: unknown
  }
  // ヘッダーに使えない文字を含む値は、fetch の例外メッセージに値ごと出てしまうため、ここで弾く
  if (typeof token !== 'string' || !/^[\x21-\x7e]+$/.test(token) || typeof expiresIn !== 'number' || !Number.isFinite(expiresIn)) {
    throw new Error('Anthropic のトークンの応答を読み取れませんでした。時間をおいてスキャンし直してください')
  }
  return { token, expiresAt: Date.now() + expiresIn * 1000 }
}

/** 交換に失敗したときの案内。応答の本文は送った値を含みうるため、エラー種別だけを出す */
function exchangeErrorMessage(status: number, body: unknown): string {
  const type = errorType(body)
  const prefix = `Anthropic のトークンを取得できませんでした（${status}${type ? ` ${type}` : ''}）。`
  if (status === 400) return `${prefix}接続に登録した Organization ID とルール ID を確認してください`
  if (status === 401) {
    return (
      `${prefix}Claude Console の Workload identity にある認証履歴で理由を確認してください。` +
      '記録がなければ、接続に登録した Organization ID とルール ID を確認してください。' +
      '記録があれば、ルールの sub・email・audience が接続時に表示された値と一致しているか、' +
      'ワークスペースが 1 つに限られているか、ルールがアーカイブされていないかを確かめてください'
    )
  }
  return `${prefix}時間をおいてスキャンし直してください`
}

/** `{ error: "invalid_grant" }`（OAuth）と `{ error: { type } }`（Anthropic の API）の両方を読む */
function errorType(body: unknown): string | null {
  const error = (body as { error?: unknown } | null)?.error
  const type = typeof error === 'object' && error !== null ? (error as { type?: unknown }).type : error
  return typeof type === 'string' && /^[a-z_]{1,50}$/.test(type) ? type : null
}
