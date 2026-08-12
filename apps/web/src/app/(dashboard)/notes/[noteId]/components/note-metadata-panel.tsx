'use client'

import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { SENSITIVITY_OPTIONS } from '@/lib/constants'
import { CategoryBadge, SensitivityBadge } from '../../components/note-card'
import { NOTE_CATEGORY_OPTIONS } from '../../components/create-note-dialog'

export type NoteMetadata = {
  category: string
  sensitivityLevel: string | null
  ownerTeam: { id: string; name: string } | null
  rotationPeriodDays: number | null
  referenceUrl: string | null
}

export type TeamOption = {
  id: string
  name: string
}

export type NoteMetadataUpdate = {
  category: string
  sensitivityLevel: string | null
  ownerTeamId: string | null
  rotationPeriodDays: number | null
  referenceUrl: string | null
}

export type NoteMetadataPanelProps = {
  metadata: NoteMetadata
  teams: TeamOption[]
  onSave: (updates: NoteMetadataUpdate) => Promise<void>
  isSaving: boolean
}

export function NoteMetadataPanel({ metadata, teams, onSave, isSaving }: NoteMetadataPanelProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [category, setCategory] = useState(metadata.category)
  const [sensitivityLevel, setSensitivityLevel] = useState(metadata.sensitivityLevel ?? '')
  const [ownerTeamId, setOwnerTeamId] = useState(metadata.ownerTeam?.id ?? '')
  const [rotationPeriodDays, setRotationPeriodDays] = useState(
    metadata.rotationPeriodDays?.toString() ?? '',
  )
  const [referenceUrl, setReferenceUrl] = useState(metadata.referenceUrl ?? '')

  function startEdit() {
    setCategory(metadata.category)
    setSensitivityLevel(metadata.sensitivityLevel ?? '')
    setOwnerTeamId(metadata.ownerTeam?.id ?? '')
    setRotationPeriodDays(metadata.rotationPeriodDays?.toString() ?? '')
    setReferenceUrl(metadata.referenceUrl ?? '')
    setIsEditing(true)
  }

  async function handleSave() {
    await onSave({
      category,
      sensitivityLevel: sensitivityLevel || null,
      ownerTeamId: ownerTeamId || null,
      rotationPeriodDays: rotationPeriodDays ? Number(rotationPeriodDays) : null,
      referenceUrl: referenceUrl || null,
    })
    setIsEditing(false)
  }

  if (isEditing) {
    return (
      <div className="border rounded-lg p-4 space-y-3 bg-white">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">カテゴリ</label>
            <select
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
            <label className="block text-xs font-medium text-gray-600 mb-1">機密性レベル</label>
            <select
              value={sensitivityLevel}
              onChange={(e) => setSensitivityLevel(e.target.value)}
              className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            >
              <option value="">未設定</option>
              {SENSITIVITY_OPTIONS.map((opt) => (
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
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">ローテーション周期（日）</label>
            <input
              type="number"
              min={1}
              max={1000}
              value={rotationPeriodDays}
              onChange={(e) => setRotationPeriodDays(e.target.value)}
              className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
              placeholder="未設定"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-xs font-medium text-gray-600 mb-1">参考リンク</label>
            <input
              type="url"
              maxLength={2048}
              value={referenceUrl}
              onChange={(e) => setReferenceUrl(e.target.value)}
              className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
              placeholder="https://example.com/runbook"
            />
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
    <div className="border rounded-lg p-4 bg-white">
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
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
        <div className="flex items-center justify-between">
          <dt className="text-gray-500">カテゴリ</dt>
          <dd><CategoryBadge category={metadata.category} /></dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-gray-500">機密性レベル</dt>
          <dd>
            {metadata.sensitivityLevel
              ? <SensitivityBadge level={metadata.sensitivityLevel} />
              : <span className="text-gray-400">未設定</span>}
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-gray-500">管理チーム</dt>
          <dd className="text-gray-900">
            {metadata.ownerTeam?.name ?? <span className="text-gray-400">未設定</span>}
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-gray-500">ローテーション周期</dt>
          <dd className="text-gray-900">
            {metadata.rotationPeriodDays !== null
              ? `${metadata.rotationPeriodDays}日`
              : <span className="text-gray-400">未設定</span>}
          </dd>
        </div>
        <div className="flex items-center justify-between col-span-2">
          <dt className="text-gray-500">参考リンク</dt>
          <dd className="text-gray-900 truncate max-w-md">
            {metadata.referenceUrl ? (
              <a
                href={metadata.referenceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 hover:underline"
              >
                {metadata.referenceUrl}
              </a>
            ) : (
              <span className="text-gray-400">未設定</span>
            )}
          </dd>
        </div>
      </dl>
    </div>
  )
}
