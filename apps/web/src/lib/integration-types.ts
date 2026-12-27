import type { IntegrationType } from '@seiton/shared'

/**
 * インテグレーション種別（integrations.type）の表示名。
 * 種別を追加するときはここだけを更新すれば、接続ダイアログの初期表示名と
 * スキャン履歴ページのヘッダ、各画面のアイコン（ServiceIcon の名前解決）に反映される。
 * 値はサービスプリセット（packages/db/src/seeds/service-presets-catalog.ts）の name と一致させる。
 */
export const INTEGRATION_TYPE_LABELS: Record<string, string> = {
  github: 'GitHub',
  gcp: 'Google Cloud',
  aws: 'AWS',
  cloudflare: 'Cloudflare',
  onepassword: '1Password',
  anthropic: 'Claude',
  openai: 'OpenAI',
  devin: 'Devin',
} satisfies Record<IntegrationType, string>
