import type { CredentialPayload } from './types'

/**
 * Credential のうち「秘密ではない」ためインテグレーションの表示用 config
 * （integrations.config）に保存してよいキーの許可リスト。
 *
 * ここに列挙されたキー以外は extractPublicIntegrationConfig の戻り値に含まれない。
 * 秘密情報（privateKey / serviceAccountKeyJson 等）は如何なる経路でも
 * integrations.config に載せてはならない — config は一覧 API・画面から参照できるため。
 */
export const PUBLIC_INTEGRATION_CONFIG_KEYS = [
  'appId',
  'installationId',
  'clientEmail',
  'clientId',
  'projectId',
  'gcpOrganizationId',
  // GCP の認証方式（'impersonation' | 'service_account_key'）。切断手順が方式で異なるため
  // カードに表示する（docs/integrations/disconnect.md）
  'gcpAuthMethod',
  'cloudflareAccountId',
  // AWS は AssumeRole ベースでキーを預からず、ロール ARN / リージョン（非秘密）を
  // フォームから直接 config に保存する（credential 由来ではない）
  'roleArn',
  'regions',
  // 1Password の同期タグ・アカウント URL はフォームから直接 config に保存する非秘密の設定
  //（credential 由来ではない。spec-integration-1password.md §5.2）
  'onepasswordSyncTag',
  'onepasswordAccountUrl',
  // Issue の作成先のリポジトリ（`owner/repo`）。フォームから直接 config に保存する
  'issueRepository',
  // Devin のスキャン範囲。null は Enterprise 全体
  'devinOrganizationId',
  // Location のオーナーチームと管理者を読み取るラベルのキー。画面から直接 config に保存する（ADR 031）
  'teamLabelKey',
  'adminLabelKey',
  // Anthropic の認証方式（'workload_identity' | 'admin_api_key'）。テナント SA を無効化して
  // よいかの判定にも使う（packages/db の hasOtherTenantServiceAccountIntegrations）
  'anthropicAuthMethod',
  'anthropicOrganizationId',
  'anthropicFederationRuleId',
] as const

export type PublicIntegrationConfigKey = (typeof PUBLIC_INTEGRATION_CONFIG_KEYS)[number]

export type PublicIntegrationConfig = Partial<Record<PublicIntegrationConfigKey, unknown>>

/** 許可リストにあるキーだけを残す。想定外のキーが混入しても構造的に落ちる */
function pickPublicKeys(source: Record<string, unknown>): PublicIntegrationConfig {
  const result: PublicIntegrationConfig = {}
  for (const key of PUBLIC_INTEGRATION_CONFIG_KEYS) {
    if (key in source) {
      result[key] = source[key]
    }
  }
  return result
}

/**
 * Credential から非秘密の表示用情報のみを抽出する。
 * 作成時（POST /api/integrations）と上書き時（PUT .../credential）で共通利用し、
 * 認証情報を差し替えたときにカードの表示（SA メールアドレス等）が古いままにならないようにする。
 */
export function extractPublicIntegrationConfig(
  credential: CredentialPayload,
): PublicIntegrationConfig {
  switch (credential.type) {
    case 'gcp': {
      // キーレス方式（impersonation）はキー JSON を持たず、テナント SA の
      // メールアドレス（非秘密）をカード表示用に公開する
      if (credential.authMethod === 'impersonation') {
        return pickPublicKeys({
          gcpAuthMethod: credential.authMethod,
          clientEmail: credential.serviceAccountEmail,
          // キー方式からの切り替え時に旧キーの clientId が config に残らないよう、
          // キーを明示的に null で出力する（保存側は { ...current, ...public } でマージする）
          clientId: null,
          projectId: credential.projectId ?? null,
          gcpOrganizationId: credential.organizationId ?? null,
        })
      }
      let saKey: Record<string, unknown> = {}
      try {
        const parsed: unknown = JSON.parse(credential.serviceAccountKeyJson)
        // "null" や "[]" のように JSON としては妥当だがオブジェクトでない場合も弾く
        // （null をそのまま使うとプロパティ参照で TypeError になる）
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          saKey = parsed as Record<string, unknown>
        }
      } catch {
        // JSON として壊れている場合はフォームの入力値のみを使う
      }
      return pickPublicKeys({
        clientEmail: saKey['client_email'] ?? null,
        clientId: saKey['client_id'] ?? null,
        projectId: credential.projectId ?? saKey['project_id'] ?? null,
        gcpOrganizationId: credential.organizationId ?? null,
        // authMethod が欠落した既存レコードはキー方式（後方互換）
        gcpAuthMethod: credential.authMethod ?? 'service_account_key',
      })
    }
    case 'github':
    case 'github_issues':
      return pickPublicKeys({
        appId: credential.appId,
        installationId: credential.installationId,
      })
    case 'cloudflare':
      return pickPublicKeys({
        cloudflareAccountId: credential.accountId,
      })
    case 'onepassword':
      // Service Account トークンから抽出できる非秘密情報はない。
      // 同期タグ・アカウント URL はフォームの config 入力から保存される
      return pickPublicKeys({})
    case 'anthropic':
      if (credential.authMethod === 'workload_identity') {
        return pickPublicKeys({
          anthropicAuthMethod: credential.authMethod,
          clientEmail: credential.serviceAccountEmail,
          anthropicOrganizationId: credential.anthropicOrganizationId,
          anthropicFederationRuleId: credential.federationRuleId,
        })
      }
      // Admin API Key から抽出できる非秘密情報はない（組織 ID は接続時に API を呼ばないため不明）。
      // キーレスから切り替えたときに古い値が残らないよう、null を明示的に出力する
      return pickPublicKeys({
        anthropicAuthMethod: 'admin_api_key',
        clientEmail: null,
        anthropicOrganizationId: null,
        anthropicFederationRuleId: null,
      })
    case 'openai':
      // Admin API Key から抽出できる非秘密情報はない
      return pickPublicKeys({})
    case 'devin':
      // null も出力する（組織から Enterprise に切り替えたとき、保存側のマージで旧 ID を残さないため）
      return pickPublicKeys({ devinOrganizationId: credential.organizationId })
  }
}
