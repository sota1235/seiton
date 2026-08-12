'use client'

import Link from 'next/link'
import { KeyRound, MapPin, NotebookText, Users } from 'lucide-react'
import { formatDate } from '@/lib/utils'

export type NoteListItem = {
  id: string
  title: string
  description: string | null
  category: string
  status: string
  sensitivityLevel: string | null
  ownerTeam: { id: string; name: string } | null
  rotationPeriodDays: number | null
  credentialCount: number
  locationCount: number
  admins: { id: string; name: string }[]
  updatedAt: string
}

const CATEGORY_LABELS: Record<string, string> = {
  system: 'システム',
  project: 'プロジェクト',
  team: 'チーム',
  audit: '監査',
  other: 'その他',
}

const SENSITIVITY_STYLES: Record<string, string> = {
  critical: 'bg-red-100 text-red-700',
  high: 'bg-orange-100 text-orange-700',
  medium: 'bg-yellow-100 text-yellow-700',
  low: 'bg-gray-100 text-gray-600',
}

export function SensitivityBadge({ level }: { level: string | null }) {
  if (!level) return null
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize ${SENSITIVITY_STYLES[level] ?? 'bg-gray-100 text-gray-600'}`}>
      {level}
    </span>
  )
}

export function CategoryBadge({ category }: { category: string }) {
  return (
    <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
      {CATEGORY_LABELS[category] ?? category}
    </span>
  )
}

export type NoteCardProps = {
  note: NoteListItem
}

export function NoteCard({ note }: NoteCardProps) {
  return (
    <Link
      href={`/notes/${note.id}`}
      className="block border rounded-lg p-4 hover:border-gray-300 hover:shadow-sm transition-all bg-white"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <NotebookText className="w-4 h-4 text-gray-400 shrink-0" />
          <span className="font-medium text-gray-900 truncate">{note.title}</span>
          {note.status === 'archived' && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 shrink-0">
              アーカイブ済み
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <SensitivityBadge level={note.sensitivityLevel} />
          <CategoryBadge category={note.category} />
        </div>
      </div>

      {note.description && (
        <p className="text-sm text-gray-600 mt-1.5 line-clamp-1">{note.description}</p>
      )}

      <div className="flex items-center gap-4 mt-3 text-xs text-gray-500">
        <span className="flex items-center gap-1">
          <KeyRound className="w-3.5 h-3.5" />
          Credential {note.credentialCount}
        </span>
        <span className="flex items-center gap-1">
          <MapPin className="w-3.5 h-3.5" />
          Location {note.locationCount}
        </span>
        {note.ownerTeam && (
          <span className="flex items-center gap-1">
            <Users className="w-3.5 h-3.5" />
            {note.ownerTeam.name}
          </span>
        )}
        <span className="ml-auto">
          {note.admins.length > 0 && (
            <span className="mr-3">
              管理者: {note.admins.slice(0, 3).map((a) => a.name).join(', ')}
              {note.admins.length > 3 && ` 他${note.admins.length - 3}名`}
            </span>
          )}
          更新: {formatDate(note.updatedAt)}
        </span>
      </div>
    </Link>
  )
}
