export type InboxItemType = 'unlinked' | 'risk' | 'rotation_due' | 'audit'
export type InboxItemStatus = 'open' | 'in_progress' | 'resolved' | 'snoozed' | 'dismissed'

export type RiskSeverity = 'critical' | 'high' | 'medium' | 'low'
export type RiskStatus = 'open' | 'resolved'

export type IntegrationType = 'github' | 'gcp' | 'aws' | 'cloudflare' | 'onepassword'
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

export type CredentialStatus = 'active' | 'inactive' | 'revoked'

export type ScanStatus = 'success' | 'partial' | 'failed'
