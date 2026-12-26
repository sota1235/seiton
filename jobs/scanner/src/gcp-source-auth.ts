import { GoogleAuth, type AuthClient } from 'google-auth-library'

/**
 * Google Cloud キーレス連携（impersonation）の source credentials、つまり
 * 「scanner 自身が seiton のワークロードであることの証明」（第 1 ホップ）を解決する。
 * テナント SA への impersonation（第 2 ホップ）は gcp-clients.ts が行う。
 *
 * 解決は ADC（Application Default Credentials）に委ねる:
 * - Cloud Run / GCE: メタデータサーバから実行サービスアカウントの認証情報（キーなし）
 * - ローカル開発: `gcloud auth application-default login` の ADC
 *   （テナント SA への roles/iam.serviceAccountTokenCreator が開発者にあれば動く）
 * - 将来 AWS 等 Google Cloud 外へデプロイする場合: Workload Identity Federation の
 *   credential configuration ファイルを `GOOGLE_APPLICATION_CREDENTIALS` に指定すれば
 *   ADC がそのまま解決するため、このモジュールの変更は不要
 *   （docs/specs/spec-gcp-keyless.md §「デプロイ先の可搬性」参照）。
 *
 * AWS 連携の source credentials 解決（aws-credentials.ts）と対になるモジュール。
 * あちらは「GCP 上で動きながら AWS に入る」ための特別経路を持つが、こちらは
 * どの実行環境でも ADC の標準契約に乗るため分岐を持たない。
 */

export const GCP_CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform'

// source client は実行環境レベルで不変（テナントに依存しない）ため、常駐 worker では
// 1 度解決したらキャッシュする。毎回 new GoogleAuth すると ADC 探索（環境変数・
// well-known ファイル・メタデータサーバ）とトークンキャッシュの破棄をスキャンごとに
// 繰り返すことになる。テナントごとの Impersonated ラッパーは gcp-clients.ts が都度作る
let cachedSourceClient: AuthClient | null = null

/** テスト用: キャッシュした source client を破棄する */
export function resetGCPSourceAuthClientForTest(): void {
  cachedSourceClient = null
}

export async function resolveGCPSourceAuthClient(): Promise<AuthClient> {
  if (cachedSourceClient) return cachedSourceClient
  const auth = new GoogleAuth({ scopes: [GCP_CLOUD_PLATFORM_SCOPE] })
  try {
    cachedSourceClient = await auth.getClient()
    return cachedSourceClient
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    throw new Error(
      `キーレス連携の実行元認証情報（ADC）を解決できません: ${reason}。` +
        'Cloud Run 上では実行サービスアカウントが自動で使われます。' +
        'ローカルでは gcloud auth application-default login を実行してください',
    )
  }
}
