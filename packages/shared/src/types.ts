export type InboxItemType = 'unlinked' | 'risk' | 'rotation_due' | 'audit'
export type InboxItemStatus = 'open' | 'in_progress' | 'resolved' | 'snoozed' | 'dismissed'

export type RiskSeverity = 'critical' | 'high' | 'medium' | 'low'
export type RiskStatus = 'open' | 'resolved'

export type IntegrationType = 'github' | 'gcp' | 'aws' | 'cloudflare' | 'onepassword' | 'anthropic'
export type IntegrationStatus = 'active' | 'error' | 'disconnected'

export type SensitivityLevel = 'critical' | 'high' | 'medium' | 'low'

export type PolicyType = 'baseline' | 'custom'

export type UserRole = 'admin' | 'member'

export type ActorType = 'user' | 'system' | 'slack_user'

export type KeyType =
  | 'api_key'
  | 'iam_access_key'
  | 'sa_key'
  | 'webhook_secret'
  | 'oauth_token'
  | 'deploy_key'
  | 'other'

export type EnrichmentSource = 'slack' | 'manual' | 'scanner' | 'extension'

// 台帳ライフサイクル（spec-inventory-lifecycle.md）。「発行元での事実」は issuer_status に分離し、
// この 2 値には発行元の状態を混ぜない
export type CredentialStatus = 'active' | 'archived'

// 人間による廃止予定の宣言
export type CredentialPlannedAction = 'revoke'

export type ScanStatus = 'success' | 'partial' | 'failed'
