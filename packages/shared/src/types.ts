/** スキャンして NHI を集めるインテグレーションの種別 */
export const SCANNABLE_INTEGRATION_TYPES = ['github', 'gcp', 'aws', 'cloudflare', 'onepassword', 'anthropic', 'openai', 'devin'] as const

export type ScannableIntegrationType = (typeof SCANNABLE_INTEGRATION_TYPES)[number]

/** 要対応タスクから Issue を作るための接続。スキャンはしない（docs/specs/spec-issue-tracker.md） */
export const ISSUE_INTEGRATION_TYPE = 'github_issues'

export type IntegrationType = ScannableIntegrationType | typeof ISSUE_INTEGRATION_TYPE

export function isScannableIntegrationType(type: string): type is ScannableIntegrationType {
  return (SCANNABLE_INTEGRATION_TYPES as readonly string[]).includes(type)
}

export type UserRole = 'admin' | 'member'
