import { fromWebToken } from '@aws-sdk/credential-providers'

/** 認証情報プロバイダの型。直接依存していない @aws-sdk/types を増やさず SDK の関数から導出する */
type AwsCredentialIdentityProvider = ReturnType<typeof fromWebToken>

/**
 * AWS へ AssumeRole する「元」の認証情報（source credentials）の解決。
 *
 * 既定では何も返さず、AWS SDK のデフォルト認証チェーンに委ねる。チェーンは
 * 環境変数 → ~/.aws → AWS_WEB_IDENTITY_TOKEN_FILE → ECS → EC2 IMDS の順に探すため、
 * ローカル・EKS・ECS・EC2・任意の Kubernetes まで seiton 側の分岐なしで動く。
 *
 * 例外は Google Cloud で、メタデータサーバから ID トークンを取る経路が
 * デフォルトチェーンの標準契約に乗らない。そのためここだけ明示的に実装し、
 * SCANNER_AWS_CREDENTIAL_SOURCE=gcp-oidc のときのみ有効化する。
 */

const GCP_METADATA_IDENTITY_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity'

/** OIDC 経由の source credentials に使うロールのセッション名 */
const RUNTIME_ROLE_SESSION_NAME = 'seiton-scanner-runtime'

/**
 * メタデータサーバへのリクエストのタイムアウト。
 * 同一ホスト内の応答なので通常はミリ秒で返る。Node の fetch は既定で
 * タイムアウトしないため、無応答時にスキャンが無期限に止まるのを防ぐ
 */
const METADATA_REQUEST_TIMEOUT_MS = 5_000

/**
 * Google Cloud のメタデータサーバから、実行中のサービスアカウントの
 * ID トークン（Google 署名の OIDC トークン）を取得する。
 *
 * audience は AWS 側のトラストポリシーの `accounts.google.com:oaud` と一致させる。
 */
export async function fetchGoogleIdToken(
  audience: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const url = `${GCP_METADATA_IDENTITY_URL}?audience=${encodeURIComponent(audience)}`

  let response: Response
  try {
    response = await fetchImpl(url, {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: AbortSignal.timeout(METADATA_REQUEST_TIMEOUT_MS),
    })
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    throw new Error(
      `Failed to reach the Google Cloud metadata server within ${METADATA_REQUEST_TIMEOUT_MS}ms: ${reason}. ` +
        'SCANNER_AWS_CREDENTIAL_SOURCE=gcp-oidc is only valid on Google Cloud compute.',
    )
  }

  if (!response.ok) {
    throw new Error(
      `Failed to fetch Google ID token from the metadata server (HTTP ${response.status}). ` +
        'SCANNER_AWS_CREDENTIAL_SOURCE=gcp-oidc is only valid on Google Cloud compute.',
    )
  }

  const token = (await response.text()).trim()
  if (!token) {
    throw new Error('The metadata server returned an empty Google ID token')
  }
  return token
}

/**
 * source credentials を解決する。
 *
 * gcp-oidc 以外では undefined を返し、デフォルト認証チェーンに解決を任せる
 * （静的キーかキーレスかはデプロイ時の環境変数で決まり、ここでは分岐しない）。
 */
export function resolveAWSSourceCredentials(
  region: string,
  env: NodeJS.ProcessEnv = process.env,
): AwsCredentialIdentityProvider | undefined {
  if (env['SCANNER_AWS_CREDENTIAL_SOURCE'] !== 'gcp-oidc') return undefined

  const roleArn = env['SCANNER_AWS_RUNTIME_ROLE_ARN']
  const audience = env['SCANNER_AWS_OIDC_AUDIENCE']
  if (!roleArn || !audience) {
    throw new Error(
      'SCANNER_AWS_CREDENTIAL_SOURCE=gcp-oidc requires SCANNER_AWS_RUNTIME_ROLE_ARN and SCANNER_AWS_OIDC_AUDIENCE',
    )
  }

  // ID トークンは 1 時間で失効する。fromWebToken の webIdentityToken は文字列で固定される
  // ため、プロバイダごと包んで呼び出しのたびに取り直す（更新時も新しいトークンを使う）
  return async () => {
    const webIdentityToken = await fetchGoogleIdToken(audience)
    return fromWebToken({
      roleArn,
      roleSessionName: RUNTIME_ROLE_SESSION_NAME,
      webIdentityToken,
      clientConfig: { region },
    })()
  }
}
