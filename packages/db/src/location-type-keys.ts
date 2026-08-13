/**
 * Location タイププリセットの機械可読キー。
 *
 * スキャナが location を書き込む際の resolveLocationType() の検索キーであり、
 * seed（location-presets.ts）とスキャナ（jobs/scanner）の両方から参照する。
 * 文字列リテラルの重複定義によるズレは「警告ログ + スキップ」という無音の
 * 欠落になるため、必ずこの定数を経由すること
 */
export const LOCATION_TYPE_KEYS = {
  GITHUB_REPO_SECRET: 'github_repo_secret',
  GITHUB_ORG_SECRET: 'github_org_secret',
  GITHUB_ENV_SECRET: 'github_env_secret',
  GITHUB_REPO: 'github_repo',
  GCP_SECRET_MANAGER: 'gcp_secret_manager',
  GCP_SA_KEY: 'gcp_sa_key',
  AWS_IAM_KEY: 'aws_iam_key',
  AWS_SECRETS_MANAGER: 'aws_secrets_manager',
} as const

export type LocationTypeKey = (typeof LOCATION_TYPE_KEYS)[keyof typeof LOCATION_TYPE_KEYS]
