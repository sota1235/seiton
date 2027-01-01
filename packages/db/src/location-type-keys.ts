/**
 * Location タイププリセットの機械可読キー。
 *
 * スキャナが location を書き込む際の resolveLocationType() の検索キーであり、
 * seed（seeds/service-presets-catalog.ts）とスキャナ（jobs/scanner）の両方から参照する。
 * 文字列リテラルの重複定義によるズレは「警告ログ + スキップ」という無音の
 * 欠落になるため、必ずこの定数を経由すること
 */
export const LOCATION_TYPE_KEYS = {
  GITHUB_REPO_SECRET: 'github_repo_secret',
  GITHUB_ORG_SECRET: 'github_org_secret',
  GITHUB_ENV_SECRET: 'github_env_secret',
  GITHUB_REPO: 'github_repo',
  GCP_SECRET_MANAGER: 'gcp_secret_manager',
  AWS_SECRETS_MANAGER: 'aws_secrets_manager',
  CLOUDFLARE_WORKERS_SECRET: 'cloudflare_workers_secret',
  CLOUDFLARE_SECRETS_STORE: 'cloudflare_secrets_store',
  CLOUDFLARE_PAGES_SECRET: 'cloudflare_pages_secret',
  ONEPASSWORD_VAULT_ITEM: 'onepassword_vault_item',
  DEVIN_SECRET: 'devin_secret',
  // seiton 自身がインテグレーション認証情報を格納している場所
  //（spec-integration-credential-self-management.md。スキャナは書き込まない）
  SEITON_INTEGRATION_CREDENTIAL_STORE: 'seiton_integration_credential_store',
} as const

export type LocationTypeKey = (typeof LOCATION_TYPE_KEYS)[keyof typeof LOCATION_TYPE_KEYS]

/** タイプの表示名。seed と、スキャナが付ける Location の名前の両方で使う */
export const LOCATION_TYPE_NAMES: Record<LocationTypeKey, string> = {
  [LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET]: 'Repository Secret',
  [LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET]: 'Organization Secret',
  [LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET]: 'Environment Secret',
  [LOCATION_TYPE_KEYS.GITHUB_REPO]: 'Repository',
  [LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER]: 'Secret Manager',
  [LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER]: 'Secrets Manager',
  [LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET]: 'Workers Secret',
  [LOCATION_TYPE_KEYS.CLOUDFLARE_SECRETS_STORE]: 'Secrets Store',
  [LOCATION_TYPE_KEYS.CLOUDFLARE_PAGES_SECRET]: 'Pages Secret',
  [LOCATION_TYPE_KEYS.ONEPASSWORD_VAULT_ITEM]: 'Vault Item',
  [LOCATION_TYPE_KEYS.DEVIN_SECRET]: 'Secret',
  [LOCATION_TYPE_KEYS.SEITON_INTEGRATION_CREDENTIAL_STORE]: 'Integration Credential Store',
}
