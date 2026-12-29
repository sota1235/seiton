/**
 * 従来のサービスアカウントキー預かり方式。
 * `authMethod` が欠落している既存レコードはこの方式として扱うこと（後方互換）。
 */
export type GCPServiceAccountKeyCredentialPayload = {
  type: 'gcp'
  authMethod?: 'service_account_key'
  serviceAccountKeyJson: string
  organizationId: string | null
  projectId: string | null
}

/**
 * キーレス方式（docs/specs/spec-gcp-keyless.md 案 B）。
 * seiton がプロビジョニングしたテナント SA を scanner が impersonate する。
 * serviceAccountEmail は公開識別子でありシークレット値ではないが、
 * 読み書きの経路を authMethod で分岐させないため credentials DB に同居させる。
 */
export type GCPImpersonationCredentialPayload = {
  type: 'gcp'
  authMethod: 'impersonation'
  serviceAccountEmail: string
  organizationId: string | null
  projectId: string | null
}

export type GCPCredentialPayload =
  | GCPServiceAccountKeyCredentialPayload
  | GCPImpersonationCredentialPayload

export type GitHubCredentialPayload = {
  type: 'github'
  appId: string
  privateKey: string
  installationId: number
  method: 'private_key' | 'kms'
}

/** Issue を作るための GitHub App。スキャン用の App とは分ける（docs/specs/spec-issue-tracker.md §5） */
export type GitHubIssuesCredentialPayload = {
  type: 'github_issues'
  appId: string
  privateKey: string
  installationId: number
}

export type CloudflareCredentialPayload = {
  type: 'cloudflare'
  apiToken: string
  accountId: string
}

export type OnePasswordCredentialPayload = {
  type: 'onepassword'
  serviceAccountToken: string
}

/**
 * Anthropic Admin API Key（Claude Console の Settings → Admin keys で発行）。
 * 組織全体の管理操作ができる最高権限級のキーのため、スキャンに必要な読み取りにしか使わない。
 * `authMethod` が欠落している既存レコードはこの方式として扱うこと（後方互換）
 */
export type AnthropicAdminApiKeyCredentialPayload = {
  type: 'anthropic'
  authMethod?: 'admin_api_key'
  adminApiKey: string
}

/**
 * キーレス方式（docs/specs/spec-anthropic-keyless.md）。
 * scanner がテナント SA の ID トークンを Anthropic の短命トークンに交換する。
 * 3 つの値はいずれも秘密ではないが、読み書きの経路を分岐させないため credentials DB に置く
 */
export type AnthropicWorkloadIdentityCredentialPayload = {
  type: 'anthropic'
  authMethod: 'workload_identity'
  serviceAccountEmail: string
  /** Anthropic の組織 ID（UUID） */
  anthropicOrganizationId: string
  /** Claude Console で作成したルールの ID（`fdrl_…`） */
  federationRuleId: string
}

export type AnthropicCredentialPayload =
  | AnthropicAdminApiKeyCredentialPayload
  | AnthropicWorkloadIdentityCredentialPayload

/**
 * OpenAI の Admin API Key（OpenAI Platform の Settings → Organization → Admin keys で発行）。
 * 組織の管理操作ができるキーのため、スキャンに必要な読み取りにしか使わない
 */
export type OpenAICredentialPayload = {
  type: 'openai'
  adminApiKey: string
}

/**
 * Devin の API キー（service user のキー）。
 * organizationId が null なら Enterprise 全体、値があればその組織だけをスキャンする
 */
export type DevinCredentialPayload = {
  type: 'devin'
  apiKey: string
  organizationId: string | null
}

export type CredentialPayload =
  | GCPCredentialPayload
  | GitHubCredentialPayload
  | GitHubIssuesCredentialPayload
  | CloudflareCredentialPayload
  | OnePasswordCredentialPayload
  | AnthropicCredentialPayload
  | OpenAICredentialPayload
  | DevinCredentialPayload
