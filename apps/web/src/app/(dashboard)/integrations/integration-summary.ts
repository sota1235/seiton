import { AWS_ALL_REGIONS } from '@seiton/shared'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'
import type { IntegrationInfoBundle } from './integration-info'

/** 一覧の行に出す 1 行要約の断片。emphasis は利用者の対応を促す項目（同期候補あり等） */
export type IntegrationSummaryPart = {
  text: string
  emphasis?: boolean
}

/**
 * seiton が認証キーを預かる種別か。AWS は AssumeRole ベースでキーを預からないため、
 * 一覧・詳細ともに認証情報の有無を表示しない（「IAM ロール連携」と表示する）。
 * 判定を一覧と詳細で別々に書くと表示が食い違うため、ここだけに置く
 */
export function usesStoredCredential(type: string): boolean {
  return type !== 'aws'
}

/** Google Cloud の認証方式の表示ラベル（切断手順の分岐にも使う。docs/integrations/disconnect.md） */
export function gcpAuthMethodLabel(authMethod: string | null): string | null {
  if (authMethod === 'impersonation') return 'キーレス'
  if (authMethod === 'service_account_key') return 'サービスアカウントキー'
  return null
}

/**
 * 一覧の行に表示する要約を組み立てる。
 * 先頭は必ず種別名で、続けて種別ごとに「どの接続か」を見分けられる最小限の情報を並べる。
 * 全文（Service Account のメールアドレス等）は詳細ページで表示する
 */
export function buildIntegrationSummary(
  type: string,
  info: Partial<IntegrationInfoBundle>,
  options: { onePasswordPendingCount?: number } = {},
): IntegrationSummaryPart[] {
  const parts: IntegrationSummaryPart[] = [{ text: INTEGRATION_TYPE_LABELS[type] ?? type }]

  if (type === 'github' && info.gitHubInfo) {
    if (info.gitHubInfo.appId) parts.push({ text: `App ID ${info.gitHubInfo.appId}` })
    if (info.gitHubInfo.installationId) parts.push({ text: `Installation ID ${info.gitHubInfo.installationId}` })
  } else if (type === 'gcp' && info.gcpInfo) {
    const method = gcpAuthMethodLabel(info.gcpInfo.authMethod)
    if (method) parts.push({ text: method })
    if (info.gcpInfo.organizationId) {
      parts.push({ text: `Organization ${info.gcpInfo.organizationDisplayName ?? info.gcpInfo.organizationId}` })
    } else if (info.gcpInfo.projectId) {
      parts.push({ text: `Project ${info.gcpInfo.projectId}` })
    }
  } else if (type === 'aws') {
    parts.push({ text: 'IAM ロール連携' })
    const regions = info.awsInfo?.regions ?? []
    if (regions === AWS_ALL_REGIONS) parts.push({ text: 'すべてのリージョン' })
    else if (regions.length > 0) {
      parts.push({ text: regions.length <= 2 ? regions.join(', ') : `${regions.length} リージョン` })
    }
  } else if (type === 'cloudflare' && info.cloudflareInfo) {
    parts.push({ text: `Account ID ${info.cloudflareInfo.accountId}` })
  } else if (type === 'onepassword') {
    if (info.onePasswordInfo?.syncTag) parts.push({ text: `同期タグ ${info.onePasswordInfo.syncTag}` })
    const pending = options.onePasswordPendingCount ?? 0
    if (pending > 0) parts.push({ text: `同期候補 ${pending} 件`, emphasis: true })
  } else if (type === 'github_issues' && info.gitHubIssuesInfo?.repository) {
    parts.push({ text: info.gitHubIssuesInfo.repository })
  } else if (type === 'anthropic' && info.anthropicInfo) {
    parts.push({ text: 'キーレス' })
  } else if (type === 'devin' && info.devinInfo) {
    parts.push({
      text: info.devinInfo.organizationId ? `Organization ID ${info.devinInfo.organizationId}` : 'Enterprise 全体',
    })
  }

  return parts
}
