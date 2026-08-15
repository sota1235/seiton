'use client'

import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { CategoryBadge } from '../../components/note-card'
import { NOTE_CATEGORY_OPTIONS } from '../../components/create-note-dialog'

export type NoteMetadata = {
  category: string
  ownerTeam: { id: string; name: string } | null
}

export type TeamOption = {
  id: string
  name: string
}

export type NoteMetadataUpdate = {
  category: string
  ownerTeamId: string | null
}

export type NoteMetadataPanelProps = {
  metadata: NoteMetadata
  teams: TeamOption[]
  /** 成功時 true を返す。失敗時は編集モードを保持する */
  onSave: (updates: NoteMetadataUpdate) => Promise<boolean>
  isSaving: boolean
}

export function NoteMetadataPanel({ metadata, teams, onSave, isSaving }: NoteMetadataPanelProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [category, setCategory] = useState(metadata.category)
  const [ownerTeamId, setOwnerTeamId] = useState(metadata.ownerTeam?.id ?? '')

  function startEdit() {
    setCategory(metadata.category)
    setOwnerTeamId(metadata.ownerTeam?.id ?? '')
    setIsEditing(true)
  }

  async function handleSave() {
    const ok = await onSave({
      category,
      ownerTeamId: ownerTeamId || null,
    })
    if (ok) setIsEditing(false)
  }

  if (isEditing) {
    return (
      <div className="border rounded-lg p-4 space-y-3 bg-white" data-testid="note-metadata-section">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1" htmlFor="note-category">
              カテゴリ
            </label>
            <select
              id="note-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            >
              {NOTE_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">管理チーム</label>
            <select
              value={ownerTeamId}
              onChange={(e) => setOwnerTeamId(e.target.value)}
              className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            >
              <option value="">未設定</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>{team.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex gap-2 justify-end">
          <button
            onClick={() => setIsEditing(false)}
            className="text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            キャンセル
          </button>
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="text-sm px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            {isSaving ? '保存中...' : '保存'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="border rounded-lg p-4 bg-white" data-testid="note-metadata-section">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-gray-900">メタデータ</h3>
        <button
          onClick={startEdit}
          className="flex items-center gap-1 text-xs px-2.5 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
        >
          <Pencil className="w-3 h-3" />
          編集
        </button>
      </div>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
        <div className="flex items-center justify-between">
          <dt className="text-gray-500">カテゴリ</dt>
          <dd><CategoryBadge category={metadata.category} /></dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-gray-500">管理チーム</dt>
          <dd className="text-gray-900">
            {metadata.ownerTeam?.name ?? <span className="text-gray-400">未設定</span>}
          </dd>
        </div>
      </dl>
    </div>
  )
}
