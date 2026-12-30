'use client'

import { Unlink } from 'lucide-react'
import { ExternalLink } from '@/components/external-link'
import { ServiceIcon } from '@/components/icons'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Button, IconButton } from '@/components/ui/button'
import { ListRow } from '@/components/ui/list'
import { RowCheckbox } from '@/components/ui/selection'
import { formatDate } from '@/lib/utils'
import type { InputRequestSummary, IssueLinkSummary, IssueSubject, TaskItem as ServerTaskItem } from '@seiton/db'
import { TASK_TYPE_LABELS, type TaskType } from '@/lib/task-types'
import { taskSubject } from '../task-targets'

/** API は Date を JSON で文字列として返すため、サーバー側の型の Date を string に置き換えたもの */
type Serialized<T> = {
  [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K]
}
type SerializeUnion<T> = T extends object ? Serialized<T> : never

export type TaskItem = SerializeUnion<ServerTaskItem>
export type InputRequestItem = Serialized<InputRequestSummary>

function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))

  if (diffDays === 0) return '今日'
  if (diffDays === 1) return '1日前'
  if (diffDays < 30) return `${diffDays}日前`
  if (diffDays < 365) return `${Math.floor(diffDays / 30)}ヶ月前`
  return `${Math.floor(diffDays / 365)}年前`
}

const DAY_MS = 24 * 60 * 60 * 1000

function formatRemaining(dateStr: string): string {
  const days = Math.floor((new Date(dateStr).getTime() - Date.now()) / DAY_MS)
  return `${formatDate(dateStr)}（${days < 1 ? '残り 1 日未満' : `残り ${days} 日`}）`
}

/** 過ぎた期日を、過ぎてからの日数と一緒に示す */
function formatOverdue(date: Date): string {
  const days = Math.floor((Date.now() - date.getTime()) / DAY_MS)
  return `${formatDate(date.toISOString())}（${days < 1 ? '1 日未満の超過' : `${days} 日超過`}）`
}

// Record で網羅することで、タスク種別を追加した際に定義の追加をコンパイルエラーで強制する。
// danger は、すでに使えない・使われてはいけない鍵が残っているもの
const TASK_TYPE_TONES = {
  leaked: 'danger',
  unlinked: 'warning',
  rotation_due: 'warning',
  expired: 'danger',
  expiring_soon: 'warning',
  note_unattached: 'neutral',
  revoke_pending: 'warning',
  issuer_dead: 'danger',
  issuer_missing: 'warning',
  links_all_dead: 'warning',
  dead_key_deployed: 'danger',
  integration_disconnected: 'neutral',
  archived_but_present: 'danger',
} satisfies Record<TaskType, BadgeTone>

/** 発行元が返す状態の表示名。無効化されただけなら発行元で戻せるため、区別できるように出す */
const ISSUER_STATUS_LABELS: Record<string, string> = {
  inactive: '無効化',
  expired: '期限切れ',
  archived: 'アーカイブ済み',
}

type TaskRowContent = {
  href: string
  serviceName: string
  title: string
  /** 種別の中での状態。種別のバッジと違い、常に出す */
  stateBadge?: React.ReactNode
  /** 種別のバッジの色。省略すると種別の既定の色 */
  typeTone?: BadgeTone
  /** 対象を見分けるための補足（サービス・種別など） */
  description?: React.ReactNode
  /** いつの話か（期限・経過） */
  meta?: React.ReactNode
  /** 種別の名前だけでは、何をすればよいか分かりにくいものだけに付ける案内 */
  guidance?: string
}

const credentialHref = (credentialId: string) => `/inventory/credentials/${credentialId}`
const locationHref = (locationId: string) => `/inventory/${locationId}`

/** Credential は名前で示す。名前がなければサービスと種別で代える */
function credentialContent(
  task: Extract<TaskItem, { credentialId: string }>,
): Pick<TaskRowContent, 'href' | 'serviceName' | 'title' | 'description'> {
  const typeLabel = `${task.serviceName} / ${task.keyTypeName}`
  const hint = 'identifierHint' in task ? task.identifierHint : null
  return {
    href: credentialHref(task.credentialId),
    serviceName: task.serviceName,
    title: task.credentialName ?? typeLabel,
    description: (task.credentialName || hint) && (
      <>
        {task.credentialName && <span className="mr-2">{typeLabel}</span>}
        {hint && <span className="font-mono">••••{hint}</span>}
      </>
    ),
  }
}

/** Location は名前で示す。名前がなければ識別子で代え、あれば識別子を補足に回す */
function locationContent(
  task: Extract<TaskItem, { locationId: string }>,
): Pick<TaskRowContent, 'href' | 'serviceName' | 'title' | 'description'> {
  const place = `${task.serviceName} / ${task.path || task.typeName}`
  return {
    href: locationHref(task.locationId),
    serviceName: task.serviceName,
    title: task.locationName ?? task.identifier,
    description: task.locationName ? (
      <>
        <span className="mr-2">{place}</span>
        {task.identifier}
      </>
    ) : (
      place
    ),
  }
}

type LeakedTaskItem = Extract<TaskItem, { taskType: 'leaked' }>

function leakedContent(task: LeakedTaskItem): TaskRowContent {
  if (task.state === 'not_connected') {
    return {
      href: '/integrations',
      serviceName: task.serviceName,
      title: `${task.serviceName} のキー ${task.keyCount} 件を台帳と照合できません`,
      typeTone: 'warning',
      guidance: `${task.serviceName} を接続すると、持ち主と、今も使えるかどうかを確かめられます`,
    }
  }
  const hint = task.identifierHint.slice(-4)
  const content: TaskRowContent =
    task.state === 'unregistered'
      ? {
          href: `/inbox/leaks/${task.leakId}`,
          serviceName: task.serviceName,
          title: `${task.serviceName} / ${task.keyTypeName}`,
          description: <span className="font-mono">••••{hint}</span>,
          stateBadge: <Badge tone="danger">台帳になし</Badge>,
          guidance: '接続済みのアカウントに見つからないキーです。持ち主を確かめてください',
        }
      : task.state === 'inactive'
        ? {
            ...credentialContent({ ...task, identifierHint: hint }),
            stateBadge: <Badge tone="warning">無効化済み</Badge>,
            typeTone: 'warning',
            guidance: '発行元で有効に戻せる状態です。不要なら削除してください',
          }
        : {
            ...credentialContent({ ...task, identifierHint: hint }),
            guidance: task.isSynced
              ? '今も使えるキーです。発行元で失効させてください'
              : '発行元で失効させてから、アーカイブしてください',
          }
  return {
    ...content,
    ...(task.isDismissed && { stateBadge: <Badge>対応不要</Badge>, guidance: undefined }),
    meta: (
      <>
        <span>
          {task.repository}
          {task.placeCount > 1 && ` ほか ${task.placeCount - 1} 箇所`}
        </span>
        <span>検出: {formatDate(task.detectedAt)}</span>
      </>
    ),
  }
}

// 戻り値型を明示した網羅的 switch にすることで、タスク種別を追加した際に
// 分岐の追加をコンパイルエラーで強制する
function taskContent(task: TaskItem): TaskRowContent {
  switch (task.taskType) {
    case 'leaked':
      return leakedContent(task)
    case 'unlinked':
      return {
        ...locationContent(task),
        meta: `検出: ${formatRelativeTime(task.firstDetectedAt)}`,
      }
    case 'note_unattached':
      return { ...credentialContent(task), meta: `登録: ${formatRelativeTime(task.createdAt)}` }
    case 'revoke_pending':
      return {
        ...credentialContent(task),
        guidance: '発行元のコンソールで失効させてください。失効を検知すると、次の段階に進みます',
      }
    case 'issuer_dead': {
      const cleanup = task.activeLocationCount > 0 ? `設置先 ${task.activeLocationCount} 箇所から取り除き、` : ''
      return {
        ...credentialContent(task),
        meta:
          task.issuerStatus && `発行元の状態: ${ISSUER_STATUS_LABELS[task.issuerStatus] ?? task.issuerStatus}`,
        // 無効化されただけのキーは発行元で有効に戻せる。アーカイブだけを促すと、削除を忘れたまま台帳から外れる
        guidance:
          task.issuerStatus === 'inactive'
            ? `発行元で有効に戻せる状態です。使わないなら、${cleanup}発行元で削除してからアーカイブしてください`
            : cleanup
              ? `${cleanup}アーカイブしてください`
              : 'アーカイブして棚卸しから外せます',
      }
    }
    case 'issuer_missing':
      return {
        ...credentialContent(task),
        meta: task.issuerMissingSince && `${formatRelativeTime(task.issuerMissingSince)}から未確認`,
        guidance: '発行元の一覧から消えました。削除されたか、権限が変わった可能性があります',
      }
    case 'links_all_dead':
      return {
        ...credentialContent(task),
        guidance:
          task.apiDisabledLocationCount > 0
            ? '設置先の API が無効になり、中のシークレットを確認できません。不要なら API を一度有効にして削除し、鍵も発行元で失効させてください'
            : '設置先の Location がすべてなくなりました。まだ有効な鍵であれば失効を検討してください',
      }
    case 'integration_disconnected':
      return {
        href: task.entity === 'location' ? locationHref(task.entityId) : credentialHref(task.entityId),
        serviceName: task.serviceName,
        title: task.displayName,
        description: (task.detail || task.identifier) && (
          <>
            {task.detail}
            {task.identifier && <span className="ml-2">{task.identifier}</span>}
          </>
        ),
        meta: `連携: ${task.integrationName}`,
        guidance: '再接続するか、不要ならアーカイブしてください',
      }
    case 'archived_but_present':
      return {
        ...credentialContent(task),
        meta: task.issuerSyncedAt && `最終確認: ${formatRelativeTime(task.issuerSyncedAt)}`,
        guidance: '発行元にまだキーがあります。発行元で削除するか、使い続けるなら復元してください',
      }
    case 'dead_key_deployed':
      return {
        ...locationContent(task),
        guidance: '設置されている鍵は、すべて失効・アーカイブ済みです。設置先から取り除いてください',
      }
    case 'expiring_soon':
      return {
        ...credentialContent(task),
        meta: (
          <>
            {task.issuerExpiresAt && <span>有効期限: {formatRemaining(task.issuerExpiresAt)}</span>}
            {task.rotationDueAt && <span>次のローテーション: {formatRemaining(task.rotationDueAt)}</span>}
          </>
        ),
      }
    case 'expired':
      return {
        ...credentialContent(task),
        meta: task.issuerExpiresAt && `有効期限: ${formatOverdue(new Date(task.issuerExpiresAt))}`,
      }
    case 'rotation_due':
      return {
        ...credentialContent(task),
        meta:
          task.rotationPeriodDays !== null &&
          `ローテーション: ${formatOverdue(
            new Date(new Date(task.lastRotatedAt ?? task.createdAt).getTime() + task.rotationPeriodDays * DAY_MS),
          )}`,
      }
  }
}

/** タスクから Issue を作る対象。note_unattached は台帳の整理なので、Issue にしない。
 * 台帳にない漏洩したキーは、Issue を紐付ける Credential がない */
export function taskIssueSubject(task: TaskItem): IssueSubject | null {
  return task.taskType === 'note_unattached' ? null : taskSubject(task)
}

/** Issue を新しく作れるタスクなら、その対象。対応不要にしたものからは作らせない */
export function creatableIssueSubject(task: TaskItem, issueLink: IssueLinkSummary | null): IssueSubject | null {
  if (issueLink || ('isDismissed' in task && task.isDismissed)) return null
  return taskIssueSubject(task)
}

/** 一覧の中で行を見分けるキー */
export function taskRowKey(task: TaskItem): string {
  if ('entityId' in task) return `${task.taskType}-${task.entity}-${task.entityId}`
  if ('locationId' in task) return `${task.taskType}-${task.locationId}`
  if ('credentialId' in task) return `${task.taskType}-${task.credentialId}`
  return task.state === 'unregistered' ? `leaked-${task.leakId}` : `leaked-${task.serviceName}`
}

/** Issue の状態と seiton の判定が食い違っているときに出す説明。開いていれば何も出さない */
const ISSUE_STATUS_NOTES: Record<IssueLinkSummary['status'], string | null> = {
  open: null,
  closed:
    'Issue は完了していますが、seiton ではまだ解消を確認できていません。発行元や設置先で対応した場合は、次のスキャンで確認します',
  unavailable: 'Issue を確認できません。削除されたか、GitHub App で読めなくなっています',
}

export type TaskRowProps = {
  task: TaskItem
  /** 種別のバッジを出すか。種別ごとのタブではタブ名と重複するため出さない */
  showType: boolean
  /** 対象に紐付いた Issue。同じ対象の行はすべて同じ Issue を出す */
  issueLink?: IssueLinkSummary | null
  /** この Location の情報の入力を、Slack で誰かに依頼していれば渡す */
  inputRequest?: InputRequestItem | null
  /** 入力を依頼できるか */
  canRequestInput?: boolean
  onRequestInput?: (target: { locationId: string; title: string }) => void
  /** Issue の作成と、紐付けの解除ができるか */
  canManageIssues?: boolean
  /** 同じ対象の行のどれかで Issue を作成中か */
  isCreatingIssue?: boolean
  /** まとめて処理している間など、Issue の作成を始めさせないときに渡す */
  isCreateDisabled?: boolean
  /** この行の操作が失敗した理由 */
  actionError?: string | null
  onCreateIssue?: () => void
  /** まとめて操作できる一覧なら渡す。選べない行では null */
  selection?: { checked: boolean; disabled: boolean; onChange: (checked: boolean) => void } | null
  onUnlink?: (link: IssueLinkSummary, title: string) => void
}

function inputRequestLabel({ requestedToName, status, requestedAt }: InputRequestItem): string {
  return status === 'declined'
    ? `${requestedToName} さんは「わからない」と回答`
    : `${requestedToName} さんに依頼中（${formatRelativeTime(requestedAt)}）`
}

export function TaskRow({
  task,
  showType,
  issueLink = null,
  inputRequest = null,
  canRequestInput = false,
  onRequestInput,
  canManageIssues = false,
  isCreatingIssue = false,
  isCreateDisabled = false,
  actionError = null,
  onCreateIssue,
  selection,
  onUnlink,
}: TaskRowProps) {
  const { href, serviceName, title, stateBadge, typeTone, description, meta, guidance } = taskContent(task)
  const subject = taskIssueSubject(task)
  const canCreateIssue = canManageIssues && creatableIssueSubject(task, issueLink) !== null
  const issueNote = issueLink && ISSUE_STATUS_NOTES[issueLink.status]

  return (
    <ListRow
      href={href}
      selection={selection && <RowCheckbox label={title} {...selection} />}
      icon={<ServiceIcon serviceName={serviceName} className="h-5 w-5 shrink-0" />}
      title={title}
      badge={
        <>
          {showType && (
            <Badge tone={typeTone ?? TASK_TYPE_TONES[task.taskType]}>{TASK_TYPE_LABELS[task.taskType]}</Badge>
          )}
          {stateBadge}
        </>
      }
      description={description}
      guidance={inputRequest ? inputRequestLabel(inputRequest) : guidance}
      meta={
        issueLink?.assignee ? (
          <>
            {meta && <span>{meta}</span>}
            <span>Issue の担当者: {issueLink.assignee}</span>
          </>
        ) : (
          meta
        )
      }
      actions={
        subject && (
          <>
            {canRequestInput && task.taskType === 'unlinked' && (
              <Button size="sm" onClick={() => onRequestInput?.({ locationId: task.locationId, title })}>
                {inputRequest ? '依頼し直す' : '入力を依頼'}
              </Button>
            )}
            {issueLink ? (
              <>
                <ExternalLink href={issueLink.url} className="text-xs">
                  Issue #{issueLink.number}
                </ExternalLink>
                {canManageIssues && (
                  <IconButton
                    label="Issue の紐付けを解除"
                    icon={<Unlink />}
                    onClick={() => onUnlink?.(issueLink, title)}
                  />
                )}
              </>
            ) : (
              canCreateIssue && (
                <Button
                  size="sm"
                  busy={isCreatingIssue}
                  busyLabel="作成中..."
                  disabled={isCreateDisabled}
                  onClick={() => onCreateIssue?.()}
                >
                  Issue を作成
                </Button>
              )
            )}
          </>
        )
      }
    >
      {issueNote && <p className="mt-2 text-xs text-warning">{issueNote}</p>}
      {actionError && <p role="alert" className="mt-2 text-xs text-danger">{actionError}</p>}
    </ListRow>
  )
}
