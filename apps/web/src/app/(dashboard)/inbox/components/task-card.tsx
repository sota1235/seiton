'use client'

import Link from 'next/link'
import { Link as LinkIcon, RotateCcw, NotebookText, ArchiveX, AlertTriangle, HelpCircle, Unplug, Skull, PlugZap, Archive } from 'lucide-react'
import { ServiceIcon } from '@/components/icons'

type UnlinkedTask = {
  taskType: 'unlinked'
  locationId: string
  identifier: string
  serviceName: string
  typeName: string
  path: string
  firstDetectedAt: string
}

type RotationDueTask = {
  taskType: 'rotation_due'
  credentialId: string
  serviceName: string
  keyTypeName: string
  lastRotatedAt: string | null
  rotationPeriodDays: number
  createdAt: string
}

type NoteUnattachedTask = {
  taskType: 'note_unattached'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: string
}

type RevokePendingTask = {
  taskType: 'revoke_pending'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: string
}

type IssuerDeadTask = {
  taskType: 'issuer_dead'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  issuerStatus: string | null
  activeLocationCount: number
}

type IssuerMissingTask = {
  taskType: 'issuer_missing'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  issuerMissingSince: string | null
}

type LinksAllDeadTask = {
  taskType: 'links_all_dead'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: string
}

type DeadKeyDeployedTask = {
  taskType: 'dead_key_deployed'
  locationId: string
  identifier: string
  serviceName: string
  typeName: string
  path: string
}

type IntegrationDisconnectedTask = {
  taskType: 'integration_disconnected'
  entity: 'location' | 'credential'
  entityId: string
  displayName: string
  serviceName: string
  integrationName: string
}

type ArchivedButPresentTask = {
  taskType: 'archived_but_present'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  issuerSyncedAt: string | null
}

export type TaskItem =
  | UnlinkedTask
  | RotationDueTask
  | NoteUnattachedTask
  | RevokePendingTask
  | IssuerDeadTask
  | IssuerMissingTask
  | LinksAllDeadTask
  | DeadKeyDeployedTask
  | IntegrationDisconnectedTask
  | ArchivedButPresentTask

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

// 戻り値型を明示した網羅的 switch にすることで、タスク種別を追加した際に
// このバッジの分岐追加をコンパイルエラーで強制する
function TaskTypeBadge({ type }: { type: TaskItem['taskType'] }): React.ReactElement {
  switch (type) {
    case 'unlinked':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-800">
          <LinkIcon className="h-3 w-3" />
          未紐付け
        </span>
      )
    case 'note_unattached':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800">
          <NotebookText className="h-3 w-3" />
          Note未紐付け
        </span>
      )
    case 'rotation_due':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">
          <RotateCcw className="h-3 w-3" />
          ローテーション
        </span>
      )
    case 'revoke_pending':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-800">
          <ArchiveX className="h-3 w-3" />
          廃止予定
        </span>
      )
    case 'issuer_dead':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">
          <AlertTriangle className="h-3 w-3" />
          発行元で失効
        </span>
      )
    case 'issuer_missing':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
          <HelpCircle className="h-3 w-3" />
          発行元で未確認
        </span>
      )
    case 'links_all_dead':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-gray-200 px-2 py-0.5 text-xs font-medium text-gray-700">
          <Unplug className="h-3 w-3" />
          設置先が全滅
        </span>
      )
    case 'dead_key_deployed':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-rose-100 px-2 py-0.5 text-xs font-medium text-rose-800">
          <Skull className="h-3 w-3" />
          失効鍵が残存
        </span>
      )
    case 'integration_disconnected':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700">
          <PlugZap className="h-3 w-3" />
          切断済み連携由来
        </span>
      )
    case 'archived_but_present':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">
          <Archive className="h-3 w-3" />
          アーカイブ後も存在
        </span>
      )
  }
}

export function TaskCard({ task }: { task: TaskItem }) {
  if (task.taskType === 'unlinked') {
    return (
      <Link
        href={`/inventory/${task.locationId}`}
        className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <TaskTypeBadge type="unlinked" />
              <span className="min-w-0 truncate text-xs text-gray-500">
                {formatRelativeTime(task.firstDetectedAt)}
              </span>
            </div>
            <p className="text-sm font-medium text-gray-900 truncate">
              {task.identifier}
            </p>
            <p className="text-xs text-gray-500 truncate">
              <ServiceIcon serviceName={task.serviceName} className="w-3.5 h-3.5 inline-block align-text-bottom mr-1" />
              {task.serviceName} / {task.path || task.typeName}
            </p>
          </div>
        </div>
      </Link>
    )
  }

  if (task.taskType === 'note_unattached') {
    return (
      <Link
        href={`/inventory/credentials/${task.credentialId}`}
        className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <TaskTypeBadge type="note_unattached" />
              <span className="min-w-0 truncate text-xs text-gray-500">
                登録: {formatRelativeTime(task.createdAt)}
              </span>
            </div>
            <p className="text-sm font-medium text-gray-900 truncate">
              <ServiceIcon serviceName={task.serviceName} className="w-4 h-4 inline-block align-text-bottom mr-1.5" />
              {task.serviceName} / {task.keyTypeName}
              {task.identifierHint && (
                <span className="ml-1.5 font-normal text-gray-500">****{task.identifierHint}</span>
              )}
            </p>
            <p className="text-xs text-gray-500">
              Note が紐付けられていません。既存の Note への紐付け、または新規作成を行ってください
            </p>
          </div>
        </div>
      </Link>
    )
  }

  if (task.taskType === 'revoke_pending') {
    return (
      <Link
        href={`/inventory/credentials/${task.credentialId}`}
        className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <TaskTypeBadge type="revoke_pending" />
              {task.identifierHint && (
                <span className="min-w-0 truncate text-xs font-mono text-gray-400">••••{task.identifierHint}</span>
              )}
            </div>
            <p className="text-sm font-medium text-gray-900 truncate">
              {task.serviceName} / {task.keyTypeName}
            </p>
            <p className="text-xs text-gray-500">
              廃止予定です。発行元のコンソールでキーを失効させてください（失効を検知すると自動で次の段階に進みます）
            </p>
          </div>
        </div>
      </Link>
    )
  }

  if (task.taskType === 'issuer_dead') {
    return (
      <Link
        href={`/inventory/credentials/${task.credentialId}`}
        className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <TaskTypeBadge type="issuer_dead" />
              {task.identifierHint && (
                <span className="min-w-0 truncate text-xs font-mono text-gray-400">••••{task.identifierHint}</span>
              )}
            </div>
            <p className="text-sm font-medium text-gray-900 truncate">
              {task.serviceName} / {task.keyTypeName}
            </p>
            <p className="text-xs text-gray-500">
              発行元で失効しています（{task.issuerStatus}）。
              {task.activeLocationCount > 0
                ? `設置先 ${task.activeLocationCount} 箇所を掃除してからアーカイブしてください`
                : 'アーカイブして棚卸しから外せます'}
            </p>
          </div>
        </div>
      </Link>
    )
  }

  if (task.taskType === 'issuer_missing') {
    return (
      <Link
        href={`/inventory/credentials/${task.credentialId}`}
        className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <TaskTypeBadge type="issuer_missing" />
              {task.issuerMissingSince && (
                <span className="min-w-0 truncate text-xs text-gray-500">
                  {formatRelativeTime(task.issuerMissingSince)}から未確認
                </span>
              )}
            </div>
            <p className="text-sm font-medium text-gray-900 truncate">
              {task.serviceName} / {task.keyTypeName}
            </p>
            <p className="text-xs text-gray-500">
              発行元の一覧から消えました。削除されたか、権限が変わった可能性があります
            </p>
          </div>
        </div>
      </Link>
    )
  }

  if (task.taskType === 'links_all_dead') {
    return (
      <Link
        href={`/inventory/credentials/${task.credentialId}`}
        className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <TaskTypeBadge type="links_all_dead" />
              {task.identifierHint && (
                <span className="min-w-0 truncate text-xs font-mono text-gray-400">••••{task.identifierHint}</span>
              )}
            </div>
            <p className="text-sm font-medium text-gray-900 truncate">
              {task.serviceName} / {task.keyTypeName}
            </p>
            <p className="text-xs text-gray-500">
              設置先の Location がすべてなくなりました。まだ有効な鍵であれば失効を検討してください
            </p>
          </div>
        </div>
      </Link>
    )
  }

  if (task.taskType === 'integration_disconnected') {
    return (
      <Link
        href={task.entity === 'location' ? `/inventory/${task.entityId}` : `/inventory/credentials/${task.entityId}`}
        className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <TaskTypeBadge type="integration_disconnected" />
              <span className="min-w-0 truncate text-xs text-gray-500">連携: {task.integrationName}</span>
            </div>
            <p className="text-sm font-medium text-gray-900 truncate">
              {task.displayName}
            </p>
            <p className="text-xs text-gray-500">
              切断された連携の検出データです。再接続するか、不要ならアーカイブしてください
            </p>
          </div>
        </div>
      </Link>
    )
  }

  if (task.taskType === 'archived_but_present') {
    return (
      <Link
        href={`/inventory/credentials/${task.credentialId}`}
        className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <TaskTypeBadge type="archived_but_present" />
              {task.identifierHint && (
                <span className="min-w-0 truncate text-xs font-mono text-gray-400">••••{task.identifierHint}</span>
              )}
            </div>
            <p className="text-sm font-medium text-gray-900 truncate">
              {task.serviceName} / {task.keyTypeName}
            </p>
            <p className="text-xs text-gray-500">
              アーカイブ済みですが、発行元にはまだキーが存在します
              {task.issuerSyncedAt && `（最終確認: ${formatRelativeTime(task.issuerSyncedAt)}）`}
              。発行元で失効・削除するか、使い続けるなら復元してください
            </p>
          </div>
        </div>
      </Link>
    )
  }

  if (task.taskType === 'dead_key_deployed') {
    return (
      <Link
        href={`/inventory/${task.locationId}`}
        className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <TaskTypeBadge type="dead_key_deployed" />
            </div>
            <p className="text-sm font-medium text-gray-900 truncate">
              {task.identifier}
            </p>
            <p className="text-xs text-gray-500 truncate">
              {task.serviceName} / {task.path || task.typeName} —
              設置されている鍵はすべて失効・アーカイブ済みです。設置先から取り除いてください
            </p>
          </div>
        </div>
      </Link>
    )
  }

  return (
    <Link
      href={`/inventory/credentials/${task.credentialId}`}
      className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1">
            <TaskTypeBadge type="rotation_due" />
            <span className="min-w-0 truncate text-xs text-gray-500">
              {task.lastRotatedAt
                ? `最終ローテーション: ${formatRelativeTime(task.lastRotatedAt)}`
                : `作成日: ${formatRelativeTime(task.createdAt)}`}
            </span>
          </div>
          <p className="text-sm font-medium text-gray-900 truncate">
            <ServiceIcon serviceName={task.serviceName} className="w-4 h-4 inline-block align-text-bottom mr-1.5" />
            {task.serviceName}
          </p>
          <p className="text-xs text-gray-500">
            {task.keyTypeName} / {task.rotationPeriodDays}日ごとにローテーション
          </p>
        </div>
      </div>
    </Link>
  )
}
