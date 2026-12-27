'use client'

import Link from 'next/link'
import type { LucideIcon } from 'lucide-react'
import { Link as LinkIcon, RotateCcw, Clock, TimerOff, NotebookText, ArchiveX, AlertTriangle, HelpCircle, Unplug, Skull, PlugZap, Archive } from 'lucide-react'
import { ServiceIcon } from '@/components/icons'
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

function formatRemaining(dateStr: string): string {
  const days = Math.floor((new Date(dateStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
  return `${formatDate(dateStr)}（${days < 1 ? '残り 1 日未満' : `残り ${days} 日`}）`
}

type BadgeStyle = { icon: LucideIcon; className: string; label: string }

// Record で網羅することで、タスク種別を追加した際にバッジ定義の追加をコンパイルエラーで強制する
const TASK_TYPE_BADGES = {
  unlinked: { icon: LinkIcon, className: 'bg-yellow-100 text-yellow-800', label: '未紐付け' },
  rotation_due: { icon: RotateCcw, className: 'bg-blue-100 text-blue-800', label: 'ローテーション' },
  expired: { icon: TimerOff, className: 'bg-red-100 text-red-800', label: '有効期限切れ' },
  expiring_soon: { icon: Clock, className: 'bg-amber-100 text-amber-800', label: '期限が近い' },
  note_unattached: { icon: NotebookText, className: 'bg-purple-100 text-purple-800', label: 'Note未紐付け' },
  revoke_pending: { icon: ArchiveX, className: 'bg-orange-100 text-orange-800', label: '廃止予定' },
  issuer_dead: { icon: AlertTriangle, className: 'bg-red-100 text-red-800', label: '発行元で失効' },
  issuer_missing: { icon: HelpCircle, className: 'bg-amber-100 text-amber-800', label: '発行元で未確認' },
  links_all_dead: { icon: Unplug, className: 'bg-gray-200 text-gray-700', label: '設置先が全滅' },
  dead_key_deployed: { icon: Skull, className: 'bg-rose-100 text-rose-800', label: '失効鍵が残存' },
  integration_disconnected: { icon: PlugZap, className: 'bg-slate-200 text-slate-700', label: '切断済み連携由来' },
  archived_but_present: { icon: Archive, className: 'bg-red-100 text-red-800', label: 'アーカイブ後も存在' },
} satisfies Record<TaskType, BadgeStyle>

/** タスク種別の表示名。Inbox のタブ名はバッジと同じ文言を使う */
export const TASK_TYPE_LABELS = Object.fromEntries(
  Object.entries(TASK_TYPE_BADGES).map(([type, badge]) => [type, badge.label]),
) as Record<TaskType, string>

function TaskTypeBadge({ type }: { type: TaskType }) {
  const { icon: Icon, className, label } = TASK_TYPE_BADGES[type]
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${className}`}
    >
      <Icon className="h-3 w-3" />
      {label}
    </span>
  )
}

/** バッジの隣に出す補足（相対時刻など） */
function Meta({ children }: { children: React.ReactNode }) {
  return <span className="min-w-0 truncate text-xs text-gray-500">{children}</span>
}

/** バッジの隣に出す識別子ヒント。ヒントがなければ何も出さない */
function HintMeta({ hint }: { hint: string | null }) {
  if (!hint) return null
  return <span className="min-w-0 truncate text-xs font-mono text-gray-400">••••{hint}</span>
}

type TaskCardShellProps = {
  href: string
  type: TaskType
  /** バッジの右に出す補足 */
  meta?: React.ReactNode
  title: React.ReactNode
  description: React.ReactNode
  /** 説明が長い識別子やパスを含む場合に 1 行で省略する */
  truncateDescription?: boolean
}

function TaskCardShell({ href, type, meta, title, description, truncateDescription = false }: TaskCardShellProps) {
  return (
    <Link href={href} className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1">
            <TaskTypeBadge type={type} />
            {meta}
          </div>
          <p className="text-sm font-medium text-gray-900 truncate">{title}</p>
          <p className={`text-xs text-gray-500${truncateDescription ? ' truncate' : ''}`}>{description}</p>
        </div>
      </div>
    </Link>
  )
}

const credentialHref = (credentialId: string) => `/inventory/credentials/${credentialId}`
const locationHref = (locationId: string) => `/inventory/${locationId}`

// 戻り値型を明示した網羅的 switch にすることで、タスク種別を追加した際に
// カードの分岐追加をコンパイルエラーで強制する
export function TaskCard({ task }: { task: TaskItem }): React.ReactElement {
  switch (task.taskType) {
    case 'unlinked':
      return (
        <TaskCardShell
          href={locationHref(task.locationId)}
          type={task.taskType}
          meta={<Meta>{formatRelativeTime(task.firstDetectedAt)}</Meta>}
          title={task.identifier}
          truncateDescription
          description={
            <>
              <ServiceIcon serviceName={task.serviceName} className="w-3.5 h-3.5 inline-block align-text-bottom mr-1" />
              {task.serviceName} / {task.path || task.typeName}
            </>
          }
        />
      )
    case 'note_unattached':
      return (
        <TaskCardShell
          href={credentialHref(task.credentialId)}
          type={task.taskType}
          meta={<Meta>登録: {formatRelativeTime(task.createdAt)}</Meta>}
          title={
            <>
              <ServiceIcon serviceName={task.serviceName} className="w-4 h-4 inline-block align-text-bottom mr-1.5" />
              {task.serviceName} / {task.keyTypeName}
              {task.identifierHint && (
                <span className="ml-1.5 font-normal text-gray-500">****{task.identifierHint}</span>
              )}
            </>
          }
          description="Note が紐付けられていません。既存の Note への紐付け、または新規作成を行ってください"
        />
      )
    case 'revoke_pending':
      return (
        <TaskCardShell
          href={credentialHref(task.credentialId)}
          type={task.taskType}
          meta={<HintMeta hint={task.identifierHint} />}
          title={`${task.serviceName} / ${task.keyTypeName}`}
          description="廃止予定です。発行元のコンソールでキーを失効させてください（失効を検知すると自動で次の段階に進みます）"
        />
      )
    case 'issuer_dead':
      return (
        <TaskCardShell
          href={credentialHref(task.credentialId)}
          type={task.taskType}
          meta={<HintMeta hint={task.identifierHint} />}
          title={`${task.serviceName} / ${task.keyTypeName}`}
          description={
            <>
              発行元で失効しています（{task.issuerStatus}）。
              {task.activeLocationCount > 0
                ? `設置先 ${task.activeLocationCount} 箇所を掃除してからアーカイブしてください`
                : 'アーカイブして棚卸しから外せます'}
            </>
          }
        />
      )
    case 'issuer_missing':
      return (
        <TaskCardShell
          href={credentialHref(task.credentialId)}
          type={task.taskType}
          meta={task.issuerMissingSince && <Meta>{formatRelativeTime(task.issuerMissingSince)}から未確認</Meta>}
          title={`${task.serviceName} / ${task.keyTypeName}`}
          description="発行元の一覧から消えました。削除されたか、権限が変わった可能性があります"
        />
      )
    case 'links_all_dead':
      return (
        <TaskCardShell
          href={credentialHref(task.credentialId)}
          type={task.taskType}
          meta={<HintMeta hint={task.identifierHint} />}
          title={`${task.serviceName} / ${task.keyTypeName}`}
          description={
            task.apiDisabledLocationCount > 0
              ? '設置先の API が無効になり、中のシークレットを確認できません。不要なら API を一度有効にして削除し、鍵も発行元で失効させてください'
              : '設置先の Location がすべてなくなりました。まだ有効な鍵であれば失効を検討してください'
          }
        />
      )
    case 'integration_disconnected':
      return (
        <TaskCardShell
          href={task.entity === 'location' ? locationHref(task.entityId) : credentialHref(task.entityId)}
          type={task.taskType}
          meta={<Meta>連携: {task.integrationName}</Meta>}
          title={task.displayName}
          description="切断された連携の検出データです。再接続するか、不要ならアーカイブしてください"
        />
      )
    case 'archived_but_present':
      return (
        <TaskCardShell
          href={credentialHref(task.credentialId)}
          type={task.taskType}
          meta={<HintMeta hint={task.identifierHint} />}
          title={`${task.serviceName} / ${task.keyTypeName}`}
          description={
            <>
              アーカイブ済みですが、発行元にはまだキーが存在します
              {task.issuerSyncedAt && `（最終確認: ${formatRelativeTime(task.issuerSyncedAt)}）`}
              。発行元で失効・削除するか、使い続けるなら復元してください
            </>
          }
        />
      )
    case 'dead_key_deployed':
      return (
        <TaskCardShell
          href={locationHref(task.locationId)}
          type={task.taskType}
          title={task.identifier}
          truncateDescription
          description={
            <>
              {task.serviceName} / {task.path || task.typeName} —
              設置されている鍵はすべて失効・アーカイブ済みです。設置先から取り除いてください
            </>
          }
        />
      )
    case 'expiring_soon':
      return (
        <TaskCardShell
          href={credentialHref(task.credentialId)}
          type={task.taskType}
          meta={<HintMeta hint={task.identifierHint} />}
          title={`${task.serviceName} / ${task.keyTypeName}`}
          description={
            <>
              {task.issuerExpiresAt && `有効期限: ${formatRemaining(task.issuerExpiresAt)}。`}
              {task.rotationDueAt && `次のローテーション: ${formatRemaining(task.rotationDueAt)}。`}
              新しい鍵に入れ替えてください
            </>
          }
        />
      )
    case 'expired':
      return (
        <TaskCardShell
          href={credentialHref(task.credentialId)}
          type={task.taskType}
          meta={<HintMeta hint={task.identifierHint} />}
          title={`${task.serviceName} / ${task.keyTypeName}`}
          description={
            <>
              {task.issuerExpiresAt && `${formatDate(task.issuerExpiresAt)} に有効期限が切れました。`}
              使い続けるなら新しい鍵に入れ替え、不要なら発行元で削除してください
            </>
          }
        />
      )
    case 'rotation_due':
      return (
        <TaskCardShell
          href={credentialHref(task.credentialId)}
          type={task.taskType}
          meta={
            <Meta>
              {task.lastRotatedAt
                ? `最終ローテーション: ${formatRelativeTime(task.lastRotatedAt)}`
                : `作成日: ${formatRelativeTime(task.createdAt)}`}
            </Meta>
          }
          title={
            <>
              <ServiceIcon serviceName={task.serviceName} className="w-4 h-4 inline-block align-text-bottom mr-1.5" />
              {task.serviceName}
            </>
          }
          description={`${task.keyTypeName} / ${task.rotationPeriodDays}日ごとにローテーション`}
        />
      )
  }
}
