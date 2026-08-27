'use client'

import Link from 'next/link'
import { Link as LinkIcon, RotateCcw, NotebookText } from 'lucide-react'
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

export type TaskItem = UnlinkedTask | RotationDueTask | NoteUnattachedTask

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
        <span className="inline-flex items-center gap-1 rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-800">
          <LinkIcon className="h-3 w-3" />
          未紐付け
        </span>
      )
    case 'note_unattached':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800">
          <NotebookText className="h-3 w-3" />
          Note未紐付け
        </span>
      )
    case 'rotation_due':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">
          <RotateCcw className="h-3 w-3" />
          ローテーション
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
              <span className="text-xs text-gray-500">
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
              <span className="text-xs text-gray-500">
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

  return (
    <Link
      href={`/inventory/credentials/${task.credentialId}`}
      className="block rounded-lg border p-4 hover:bg-gray-50 transition-colors"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1">
            <TaskTypeBadge type="rotation_due" />
            <span className="text-xs text-gray-500">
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
