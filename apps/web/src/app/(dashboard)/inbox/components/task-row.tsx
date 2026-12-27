'use client'

import { ServiceIcon } from '@/components/icons'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { ListRow } from '@/components/ui/list'
import { formatDate } from '@/lib/utils'
import type { TaskItem as ServerTaskItem } from '@/app/api/tasks/task-queries'
import type { TaskType } from '@/lib/task-types'

/** API は Date を JSON で文字列として返すため、サーバー側の型の Date を string に置き換えたもの */
type Serialized<T> = {
  [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K]
}
type SerializeUnion<T> = T extends object ? Serialized<T> : never

export type TaskItem = SerializeUnion<ServerTaskItem>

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
const TASK_TYPE_BADGES = {
  unlinked: { tone: 'warning', label: '未紐付け' },
  rotation_due: { tone: 'warning', label: 'ローテーション' },
  expired: { tone: 'danger', label: '有効期限切れ' },
  expiring_soon: { tone: 'warning', label: '期限が近い' },
  note_unattached: { tone: 'neutral', label: 'Note未紐付け' },
  revoke_pending: { tone: 'warning', label: '廃止予定' },
  issuer_dead: { tone: 'danger', label: '発行元で失効' },
  issuer_missing: { tone: 'warning', label: '発行元で未確認' },
  links_all_dead: { tone: 'warning', label: '設置先が全滅' },
  dead_key_deployed: { tone: 'danger', label: '失効鍵が残存' },
  integration_disconnected: { tone: 'neutral', label: '切断済み連携由来' },
  archived_but_present: { tone: 'danger', label: 'アーカイブ後も存在' },
} satisfies Record<TaskType, { tone: BadgeTone; label: string }>

/** タスク種別の表示名。Task のタブ名はバッジと同じ文言を使う */
export const TASK_TYPE_LABELS = Object.fromEntries(
  Object.entries(TASK_TYPE_BADGES).map(([type, badge]) => [type, badge.label]),
) as Record<TaskType, string>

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
        {task.credentialName && typeLabel}
        {hint && <span className="ml-2 font-mono first:ml-0">••••{hint}</span>}
      </>
    ),
  }
}

// 戻り値型を明示した網羅的 switch にすることで、タスク種別を追加した際に
// 分岐の追加をコンパイルエラーで強制する
function taskContent(task: TaskItem): TaskRowContent {
  switch (task.taskType) {
    case 'unlinked':
      return {
        href: locationHref(task.locationId),
        serviceName: task.serviceName,
        title: task.identifier,
        description: `${task.serviceName} / ${task.path || task.typeName}`,
        meta: `検出: ${formatRelativeTime(task.firstDetectedAt)}`,
      }
    case 'note_unattached':
      return { ...credentialContent(task), meta: `登録: ${formatRelativeTime(task.createdAt)}` }
    case 'revoke_pending':
      return {
        ...credentialContent(task),
        guidance: '発行元のコンソールで失効させてください。失効を検知すると、次の段階に進みます',
      }
    case 'issuer_dead':
      return {
        ...credentialContent(task),
        meta:
          task.issuerStatus && `発行元の状態: ${ISSUER_STATUS_LABELS[task.issuerStatus] ?? task.issuerStatus}`,
        guidance:
          task.activeLocationCount > 0
            ? `設置先 ${task.activeLocationCount} 箇所から取り除き、アーカイブしてください`
            : 'アーカイブして棚卸しから外せます',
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
        description: task.detail,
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
        href: locationHref(task.locationId),
        serviceName: task.serviceName,
        title: task.identifier,
        description: `${task.serviceName} / ${task.path || task.typeName}`,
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

export type TaskRowProps = {
  task: TaskItem
  /** 種別のバッジを出すか。種別ごとのタブではタブ名と重複するため出さない */
  showType: boolean
}

export function TaskRow({ task, showType }: TaskRowProps) {
  const { href, serviceName, title, description, meta, guidance } = taskContent(task)
  const { tone, label } = TASK_TYPE_BADGES[task.taskType]
  return (
    <ListRow
      href={href}
      icon={<ServiceIcon serviceName={serviceName} className="h-5 w-5 shrink-0" />}
      title={title}
      badge={showType && <Badge tone={tone}>{label}</Badge>}
      description={description}
      guidance={guidance}
      meta={meta}
    />
  )
}
