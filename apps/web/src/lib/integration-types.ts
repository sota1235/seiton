/**
 * インテグレーション種別（integrations.type）の表示名。
 * 種別を追加するときはここだけを更新すれば、接続ダイアログの初期表示名と
 * スキャン履歴ページのヘッダの両方に反映される。
 */
export const INTEGRATION_TYPE_LABELS: Record<string, string> = {
  github: 'GitHub',
  gcp: 'Google Cloud',
  aws: 'AWS',
  cloudflare: 'Cloudflare',
  onepassword: '1Password',
}
