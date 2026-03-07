'use client'

import Link from 'next/link'
import { Link as LinkIcon, RotateCcw } from 'lucide-react'

type UnlinkedTask = {
  taskType: 'unlinked'
  locationId: string
  identifier: string
  integrationType: string
  locationType: string
  path: string
  firstDetectedAt: string
}

type RotationDueTask = {
  taskType: 'rotation_due'
  credentialId: string
  serviceName: string
  keyType: string
  lastRotatedAt: string | null
  rotationPeriodDays: number
  createdAt: string
}

export type TaskItem = UnlinkedTask | RotationDueTask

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

function TaskTypeBadge({ type }: { type: 'unlinked' | 'rotation_due' }) {
  if (type === 'unlinked') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-800">
        <LinkIcon className="h-3 w-3" />
        未紐付け
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">
      <RotateCcw className="h-3 w-3" />
      ローテーション
    </span>
  )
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
              {task.integrationType} / {task.path || task.locationType}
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
            {task.serviceName}
          </p>
          <p className="text-xs text-gray-500">
            {task.keyType} / {task.rotationPeriodDays}日ごとにローテーション
          </p>
        </div>
      </div>
    </Link>
  )
}
