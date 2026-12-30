import { AUDIT_ACTIONS, RESOURCE_TYPES } from '@seiton/db/constants'
import { formatIssueLabels } from '@seiton/shared'
import { NOTE_CATEGORY_OPTIONS, SENSITIVITY_OPTIONS } from '@/lib/constants'
import { LEAK_DISMISSAL_REASON_LABELS } from '@/lib/leak'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'
import { ISSUE_RULE_DEFAULT_LABEL } from '@/lib/issue-rules'
import { formatDate } from '@/lib/utils'

export type AuditLogEntry = {
  id: string
  actorType: string
  actorId: string | null
  /** 操作した人の名前。システムの操作や、ユーザーを特定できないときは null */
  actorName?: string | null
  /** actorType が api_token のときのトークン名（CLI 経由の操作） */
  apiTokenName?: string | null
  action: string
  resourceType: string
  resourceId: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  /** before / after に含まれる ID と表示名の対応。削除済みなどで引けない ID は含まれない */
  references?: Record<string, string>
  /** 接続の履歴で、どの接続か。関連データも削除して切断した接続は exists が false */
  integration?: { id: string; name: string | null; exists: boolean }
  createdAt: string
}

export type AuditReferenceKind =
  | 'service'
  | 'keyType'
  | 'locationType'
  | 'team'
  | 'user'
  | 'location'
  | 'credential'
  | 'integration'

type FieldDefinition = {
  label: string
  /** 値が ID（またはその配列）のとき、何の ID か */
  reference?: AuditReferenceKind
  format?: (value: unknown) => string
  /** 空の値に意味があるときの文言。省略すると「未設定」 */
  empty?: string
}

const optionLabel = (options: readonly { value: string; label: string }[]) => (value: unknown) =>
  options.find((option) => option.value === value)?.label ?? String(value)

const STATUS_OPTIONS = [
  { value: 'active', label: '有効' },
  { value: 'archived', label: 'アーカイブ済み' },
]

/** 監査ログの before / after のキーと、画面での項目名。ここにないキーは画面に出さない */
const FIELDS: Record<string, FieldDefinition> = {
  name: { label: '名前' },
  title: { label: 'タイトル' },
  description: { label: '説明' },
  identifier: { label: '識別子' },
  serviceId: { label: 'サービス', reference: 'service' },
  serviceName: { label: 'サービス' },
  keyTypeId: { label: 'キータイプ', reference: 'keyType' },
  keyType: { label: 'キータイプ' },
  typeId: { label: 'タイプ', reference: 'locationType' },
  purpose: { label: '用途' },
  permissions: { label: '権限', format: formatPermissions },
  ownerTeamId: { label: 'オーナーチーム', reference: 'team' },
  sensitivityLevel: { label: '機密レベル', format: optionLabel(SENSITIVITY_OPTIONS) },
  rotationPeriodDays: { label: 'ローテーション間隔（日）' },
  lastRotatedAt: { label: '最終ローテーション日', format: (value) => formatDate(String(value)) },
  configUrl: { label: '設定画面の URL' },
  note: { label: 'Note' },
  // 本文は長く、履歴の行には収まらないため、変更があったことだけを示す
  body: { label: 'メモ', format: () => '変更あり' },
  category: { label: 'カテゴリ', format: optionLabel(NOTE_CATEGORY_OPTIONS) },
  status: { label: '状態', format: optionLabel(STATUS_OPTIONS) },
  plannedActionNote: { label: 'メモ' },
  dismissalReason: {
    label: '理由',
    format: (value) => (LEAK_DISMISSAL_REASON_LABELS as Record<string, string>)[String(value)] ?? String(value),
  },
  dismissalNote: { label: 'メモ' },
  linkedLocationCount: { label: '紐付けた Location の数' },
  adminUserIds: { label: '管理者', reference: 'user' },
  userId: { label: '管理者', reference: 'user' },
  requestedTo: { label: '依頼した相手', reference: 'user' },
  locationId: { label: 'Location', reference: 'location' },
  credentialIds: { label: 'Credential', reference: 'credential' },
  replacesCredentialId: { label: '入れ替え元', reference: 'credential' },
  replacedByCredentialId: { label: '入れ替え先', reference: 'credential' },
  managedIntegrationId: { label: 'インテグレーション', reference: 'integration' },
  noteTitle: { label: 'ノート' },
  issue: { label: 'Issue' },
  severity: { label: '重大度' },
  policyName: { label: 'ポリシー' },
}

const AUTH_METHOD_OPTIONS = [
  { value: 'impersonation', label: 'キーレス' },
  { value: 'workload_identity', label: 'キーレス' },
  { value: 'service_account_key', label: 'サービスアカウントキー' },
  { value: 'admin_api_key', label: 'Admin API Key' },
]

/** 接続の項目。項目名は詳細ページの「接続設定」に合わせる。config の中の項目も、同じ階層にあるものとして扱う */
const INTEGRATION_FIELDS: Record<string, FieldDefinition> = {
  displayName: { label: '表示名' },
  type: { label: '種別', format: (value) => INTEGRATION_TYPE_LABELS[String(value)] ?? String(value) },
  appId: { label: 'App ID' },
  installationId: { label: 'Installation ID' },
  issueRepository: { label: 'リポジトリ' },
  issueRules: { label: 'Issue のラベル', format: formatIssueRules },
  gcpAuthMethod: { label: '認証方式', format: optionLabel(AUTH_METHOD_OPTIONS) },
  anthropicAuthMethod: { label: '認証方式', format: optionLabel(AUTH_METHOD_OPTIONS) },
  gcpOrganizationId: { label: 'Organization' },
  projectId: { label: 'Project ID' },
  anthropicOrganizationId: { label: 'Organization ID' },
  anthropicFederationRuleId: { label: 'ルール ID' },
  clientEmail: { label: 'Service Account' },
  cloudflareAccountId: { label: 'Account ID' },
  devinOrganizationId: { label: 'スキャン範囲', empty: 'Enterprise 全体' },
  roleArn: { label: 'IAM ロール ARN' },
  regions: {
    label: 'リージョン',
    format: (value) => (value === 'all' ? 'すべてのリージョン' : Array.isArray(value) ? value.join(', ') : String(value)),
  },
  onepasswordSyncTag: { label: '同期タグ' },
  onepasswordAccountUrl: { label: 'アカウント URL' },
  teamLabelKey: { label: 'チームのラベル' },
  adminLabelKey: { label: '管理者のラベル' },
  targets: { label: 'アイテム', format: formatSyncTargets },
  credentialId: { label: 'Credential', reference: 'credential' },
  deleteAssociatedData: { label: '検出データ', format: (value) => (value === true ? '削除' : '保持') },
  deletedCredentials: { label: '削除した Credential の数' },
  deletedLocations: { label: '削除した Location の数' },
}

const fieldsOf = (resourceType: string | undefined) =>
  resourceType === RESOURCE_TYPES.INTEGRATION ? INTEGRATION_FIELDS : FIELDS

/** ノートの画面では、同じキーでも項目名が違う */
const NOTE_FIELD_LABELS: Record<string, string> = { ownerTeamId: '管理チーム' }

/** 項目名がアクション名と重複し、出しても情報が増えない組み合わせ */
const REDUNDANT_FIELDS: Record<string, string[]> = {
  [AUDIT_ACTIONS.CREDENTIAL_ARCHIVE]: ['status'],
  [AUDIT_ACTIONS.CREDENTIAL_RESTORE]: ['status'],
  [AUDIT_ACTIONS.CREDENTIAL_REVOKE]: ['status'],
}

const ACTION_LABELS: Record<string, string> = {
  [AUDIT_ACTIONS.CREDENTIAL_CREATE]: 'Credential を作成',
  [AUDIT_ACTIONS.ENRICHMENT_CREATE]: 'Credential を登録',
  [AUDIT_ACTIONS.CREDENTIAL_UPDATE]: 'Credential を更新',
  [AUDIT_ACTIONS.CREDENTIAL_REVOKE]: 'Credential を無効化', // 旧アクションの表示（過去ログ用）
  [AUDIT_ACTIONS.CREDENTIAL_ARCHIVE]: 'Credential をアーカイブ',
  [AUDIT_ACTIONS.CREDENTIAL_RESTORE]: 'Credential を復元',
  // CREDENTIAL_PLANNED_ACTION_UPDATE は after の内容で auditActionLabel が出し分ける
  // CREDENTIAL_REPLACE も、どちらのキーの履歴かで auditActionLabel が出し分ける
  [AUDIT_ACTIONS.CREDENTIAL_REPLACE_UNDO]: 'キーの入れ替えの記録を取り消し',
  [AUDIT_ACTIONS.CREDENTIAL_ADMIN_ADD]: '管理者を追加',
  [AUDIT_ACTIONS.CREDENTIAL_ADMIN_REMOVE]: '管理者を削除',
  [AUDIT_ACTIONS.NHI_LINK_CREATE]: 'Location を紐付け',
  [AUDIT_ACTIONS.NHI_LINK_DELETE]: 'Location の紐付けを解除',
  [AUDIT_ACTIONS.LOCATION_CREATE]: 'Location を作成',
  [AUDIT_ACTIONS.LOCATION_UPDATE]: 'Location を更新',
  [AUDIT_ACTIONS.LOCATION_DELETE]: 'Location をアーカイブ',
  [AUDIT_ACTIONS.LOCATION_RESTORE]: 'Location を復元',
  [AUDIT_ACTIONS.LOCATION_ADMIN_ADD]: '管理者を追加',
  [AUDIT_ACTIONS.LOCATION_ADMIN_REMOVE]: '管理者を削除',
  [AUDIT_ACTIONS.NOTE_CREATE]: 'ノートを作成',
  [AUDIT_ACTIONS.NOTE_UPDATE]: 'ノートを更新',
  [AUDIT_ACTIONS.NOTE_ADMIN_ADD]: '管理者を追加',
  [AUDIT_ACTIONS.NOTE_ADMIN_REMOVE]: '管理者を削除',
  [AUDIT_ACTIONS.ISSUE_LINK_CREATE]: 'Issue を作成',
  [AUDIT_ACTIONS.ISSUE_LINK_END]: 'Issue の紐付けを解除',
  [AUDIT_ACTIONS.INPUT_REQUEST_SEND]: 'Slack で入力を依頼',
  [AUDIT_ACTIONS.INPUT_REQUEST_DECLINE]: '入力の依頼に「わからない」と回答',
  [AUDIT_ACTIONS.LEAK_DISMISS]: '漏洩を対応不要に変更',
  [AUDIT_ACTIONS.LEAK_DISMISS_CANCEL]: '漏洩の対応不要を取り消し',
  [AUDIT_ACTIONS.INTEGRATION_CREATE]: 'インテグレーションを接続',
  [AUDIT_ACTIONS.INTEGRATION_CREATE_CANCEL]: '認証情報を保存できず、接続を取り消し',
  [AUDIT_ACTIONS.INTEGRATION_DISCONNECT]: 'インテグレーションを切断',
  [AUDIT_ACTIONS.INTEGRATION_RENAME]: '表示名を変更',
  [AUDIT_ACTIONS.INTEGRATION_CONFIG_UPDATE]: '接続設定を変更',
  [AUDIT_ACTIONS.INTEGRATION_CREDENTIAL_UPDATE]: '認証情報を更新',
  [AUDIT_ACTIONS.INTEGRATION_CREDENTIAL_DELETE]: '認証情報を削除',
  [AUDIT_ACTIONS.INTEGRATION_MANAGED_INVENTORY_CREATE]: '認証情報をインベントリに登録',
  [AUDIT_ACTIONS.INTEGRATION_MANAGED_INVENTORY_UPDATE]: 'インベントリの認証情報を新しいキーに変更',
  [AUDIT_ACTIONS.INTEGRATION_MANAGED_INVENTORY_RELEASE]: 'インベントリに登録した認証情報の管理を終了',
  [AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_APPROVE]: '同期候補を承認',
  // ONEPASSWORD_SYNC_TARGET_DISMISS は、同期中だったかで auditActionLabel が出し分ける
  [AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_RESTORE]: '却下した同期候補を元に戻した',
  [AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_DELETE]: '同期候補を削除',
  [AUDIT_ACTIONS.RISK_DETECT]: 'リスクを検出',
  [AUDIT_ACTIONS.RISK_RESOLVE]: 'リスクを解決',
}

/** 同じアクションでも内容で文言が変わるものは、before / after を見て出し分ける */
export function auditActionLabel(log: AuditLogEntry): string {
  if (log.action === AUDIT_ACTIONS.CREDENTIAL_PLANNED_ACTION_UPDATE) {
    if (log.after?.['plannedAction'] !== 'revoke') return '廃止予定から元に戻した'
    // 宣言済みのまま再設定された場合はメモの変更
    return log.before?.['plannedAction'] === 'revoke' ? '廃止予定のメモを変更した' : '廃止予定に変更した'
  }
  if (log.action === AUDIT_ACTIONS.CREDENTIAL_REPLACE) {
    return log.after?.['replacedByCredentialId'] ? '新しいキーに引き継ぎ' : '古いキーから引き継ぎ'
  }
  if (log.action === AUDIT_ACTIONS.ISSUE_LINK_END && log.before?.['endReason'] === 'resolved') {
    return log.before['isIssueClosed'] === true ? '解消を確認し、Issue を閉じた' : '解消を確認し、Issue の同期を終了'
  }
  if (log.action === AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_DISMISS) {
    const statuses = syncTargets(log.before?.['targets']).map(({ status }) => status)
    if (!statuses.includes('approved')) return '同期候補を却下'
    return statuses.every((status) => status === 'approved') ? '同期を解除' : '同期の解除と、同期候補の却下'
  }
  // ノートへの追加・除外は、ノート側と Credential 側の両方の履歴に同じアクションで残る
  const onNote = log.resourceType === RESOURCE_TYPES.NOTE
  if (log.action === AUDIT_ACTIONS.NOTE_CREDENTIAL_ADD) {
    return onNote ? 'Credential を追加' : 'ノートに追加'
  }
  if (log.action === AUDIT_ACTIONS.NOTE_CREDENTIAL_REMOVE) {
    return onNote ? 'Credential を除外' : 'ノートから除外'
  }
  return ACTION_LABELS[log.action] ?? log.action
}

/** 誰の操作か。CLI は、誰のどのトークンによるものかを併記する */
export function auditActorLabel(log: AuditLogEntry): string {
  switch (log.actorType) {
    case 'user':
      return log.actorName ?? 'ユーザー'
    case 'api_token': {
      const cli = log.apiTokenName ? `CLI（${log.apiTokenName}）` : 'CLI'
      return log.actorName ? `${log.actorName} ${cli}` : cli
    }
    case 'slack_user':
      return log.actorName ? `${log.actorName} Slack` : 'Slack ユーザー'
    case 'system':
      return 'システム'
    default:
      return log.actorType
  }
}

const isEmpty = (value: unknown) =>
  value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)

/** 権限は入力経路で形が違う。自由入力の文字列だけを表示し、発行元から取得した構造は変更の有無だけを示す */
function formatPermissions(value: unknown): string {
  const freeText =
    typeof value === 'object' && value !== null ? (value as { freeText?: unknown }).freeText : value
  return typeof freeText === 'string' && freeText !== '' ? freeText : '変更あり'
}

type SyncTarget = { status?: unknown; vaultName?: unknown; itemTitle?: unknown }

const syncTargets = (value: unknown) => (Array.isArray(value) ? (value as SyncTarget[]) : [])

function formatSyncTargets(value: unknown): string {
  return joinNames(syncTargets(value).map(({ vaultName, itemTitle }) => `${vaultName} / ${itemTitle}`))
}

type IssueRuleRecord = { team?: unknown; labels?: unknown }

function formatIssueRules(value: unknown): string {
  const rules = Array.isArray(value) ? (value as IssueRuleRecord[]) : []
  return joinNames(rules.map(({ team, labels }) =>
    `${typeof team === 'string' ? team : ISSUE_RULE_DEFAULT_LABEL}: ${Array.isArray(labels) ? formatIssueLabels(labels) : ''}`,
  ))
}

function joinNames(names: string[], total = names.length): string {
  const shown = names.slice(0, MAX_REFERENCE_NAMES).join('、')
  return total > MAX_REFERENCE_NAMES ? `${shown} ほか ${total - MAX_REFERENCE_NAMES} 件` : shown
}

/** 1 つの項目に並べる名前の上限。ノートへの一括追加では ID が数百件になりうる */
const MAX_REFERENCE_NAMES = 5

function formatReference(value: unknown, references: Record<string, string>): string {
  const ids = Array.isArray(value) ? value : [value]
  const names = ids
    .slice(0, MAX_REFERENCE_NAMES)
    .map((id) => (Object.hasOwn(references, String(id)) ? references[String(id)]! : '（削除済み）'))
  return joinNames(names, ids.length)
}

/** 接続設定は config の中に記録される。項目ごとに比べられるよう、外の項目と同じ階層に並べる */
function valuesOf(log: AuditLogEntry, values: Record<string, unknown> | null): Record<string, unknown> {
  if (log.resourceType !== RESOURCE_TYPES.INTEGRATION) return values ?? {}
  return { ...values, ...(values?.['config'] as Record<string, unknown> | null | undefined) }
}

export type AuditChange = { label: string; value: string }

/**
 * 変更内容を「項目名: 値」の並びにする。変更後の値を出し、削除・解除のように
 * 変更後がない操作では変更前の値を出す。値が変わっていない項目は出さない
 */
export function auditChanges(log: AuditLogEntry): AuditChange[] {
  const before = valuesOf(log, log.before)
  const hasAfter = log.after !== null && Object.keys(log.after).length > 0
  const source = hasAfter ? valuesOf(log, log.after) : before
  const labelOf = (key: string, field: FieldDefinition) =>
    (log.resourceType === RESOURCE_TYPES.NOTE ? NOTE_FIELD_LABELS[key] : undefined) ?? field.label
  const redundant = REDUNDANT_FIELDS[log.action] ?? []

  // 保存された JSON はキーの順序を保たないため、項目の定義に書いた順で並べる
  return Object.entries(fieldsOf(log.resourceType)).flatMap(([key, field]) => {
    if (!Object.hasOwn(source, key) || redundant.includes(key)) return []
    const value = source[key]

    if (hasAfter) {
      const previous = before[key]
      if (isEmpty(value) && isEmpty(previous) && !(field.empty && previous === undefined)) return []
      if (JSON.stringify(previous) === JSON.stringify(value)) return []
    }
    if (isEmpty(value)) return hasAfter ? [{ label: labelOf(key, field), value: field.empty ?? '未設定' }] : []

    const text = field.reference
      ? formatReference(value, log.references ?? {})
      : (field.format?.(value) ?? String(value))
    return [{ label: labelOf(key, field), value: text }]
  })
}

/** before / after に含まれる ID のうち、画面に名前を出すものを種類ごとに集める（サーバー側で表示名を引くため） */
export function collectAuditReferences(
  log: Pick<AuditLogEntry, 'before' | 'after'> & { resourceType?: string },
): { kind: AuditReferenceKind; id: string }[] {
  const fields = fieldsOf(log.resourceType)
  return [log.before, log.after].flatMap((values) =>
    Object.entries(values ?? {}).flatMap(([key, value]) => {
      const kind = Object.hasOwn(fields, key) ? fields[key]!.reference : undefined
      if (!kind) return []
      return (Array.isArray(value) ? value.slice(0, MAX_REFERENCE_NAMES) : [value])
        .filter((id): id is string => typeof id === 'string' && id !== '')
        .map((id) => ({ kind, id }))
    }),
  )
}
