/** スキャンして NHI を集めるインテグレーションの種別 */
export const SCANNABLE_INTEGRATION_TYPES = ['github', 'gcp', 'aws', 'cloudflare', 'onepassword', 'anthropic', 'openai', 'devin'] as const

export type ScannableIntegrationType = (typeof SCANNABLE_INTEGRATION_TYPES)[number]

/** 要対応タスクから Issue を作るための接続。スキャンはしない（docs/specs/spec-issue-tracker.md） */
export const ISSUE_INTEGRATION_TYPE = 'github_issues'

/** Issue を作る先になれる接続の種別。Jira などを足すときはここに加える */
export const ISSUE_INTEGRATION_TYPES = [ISSUE_INTEGRATION_TYPE] as const

export type IssueIntegrationType = (typeof ISSUE_INTEGRATION_TYPES)[number]

export function isIssueIntegrationType(type: string): type is IssueIntegrationType {
  return (ISSUE_INTEGRATION_TYPES as readonly string[]).includes(type)
}

export type IntegrationType = ScannableIntegrationType | IssueIntegrationType

export function isScannableIntegrationType(type: string): type is ScannableIntegrationType {
  return (SCANNABLE_INTEGRATION_TYPES as readonly string[]).includes(type)
}

export type UserRole = 'admin' | 'member'
