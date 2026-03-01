export const KEY_TYPE_OPTIONS = [
  { value: 'pat', label: 'PAT' },
  { value: 'access_key', label: 'アクセスキー' },
  { value: 'service_account', label: 'サービスアカウント' },
  { value: 'api_key', label: 'APIキー' },
  { value: 'deploy_key', label: 'デプロイキー' },
  { value: 'oauth_token', label: 'OAuthトークン' },
  { value: 'ssh_key', label: 'SSHキー' },
] as const

export const SENSITIVITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
] as const
