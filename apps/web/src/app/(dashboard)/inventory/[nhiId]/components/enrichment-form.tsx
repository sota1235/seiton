'use client'

import { useState, useEffect, useRef } from 'react'
import { Loader2, X, ChevronDown } from 'lucide-react'
import { KEY_TYPE_OPTIONS, SENSITIVITY_OPTIONS } from '@/lib/constants'

export type EnrichmentFormData = {
  serviceName: string
  keyType: string
  purpose: string
  permissions: string
  ownerTeamName: string
  ownerTeamId: string
  sensitivityLevel: string
  rotationPeriodDays: string
  identifierHint: string
  adminUserIds: string[]
}

type TeamOption = {
  id: string
  name: string
}

type UserOption = {
  id: string
  name: string
  email: string
}

export type EnrichmentFormProps = {
  onSubmit: (data: EnrichmentFormData) => Promise<void>
  onCancel: () => void
  isSubmitting: boolean
  users: UserOption[]
  currentUserId: string | null
}

function AdminUserSelect({
  users,
  currentUserId,
  selectedUserIds,
  onChange,
}: {
  users: UserOption[]
  currentUserId: string | null
  selectedUserIds: string[]
  onChange: (ids: string[]) => void
}) {
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const filteredUsers = users
    .filter((u) => !selectedUserIds.includes(u.id))
    .filter((u) => {
      if (!search) return true
      const q = search.toLowerCase()
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    })
    .sort((a, b) => {
      if (a.id === currentUserId) return -1
      if (b.id === currentUserId) return 1
      return 0
    })

  function handleSelect(userId: string) {
    onChange([...selectedUserIds, userId])
    setSearch('')
    setOpen(false)
  }

  function handleRemove(userId: string) {
    onChange(selectedUserIds.filter((id) => id !== userId))
  }

  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">管理者（任意）</label>
      <div ref={containerRef} className="relative">
        <div
          className="flex items-center border rounded-md bg-white cursor-text"
          onClick={() => {
            setOpen(true)
            inputRef.current?.focus()
          }}
        >
          <input
            ref={inputRef}
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setOpen(true)
            }}
            onFocus={() => setOpen(true)}
            className="flex-1 text-sm px-3 py-1.5 bg-transparent outline-none text-gray-700 placeholder-gray-400"
            placeholder="ユーザーを検索..."
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setOpen(!open)
              if (!open) inputRef.current?.focus()
            }}
            className="px-2 py-1.5 text-gray-400 hover:text-gray-600 transition-colors"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
        {open && (
          <ul className="absolute z-10 mt-1 w-full bg-white border rounded-md shadow-lg max-h-48 overflow-y-auto">
            {filteredUsers.length === 0 ? (
              <li className="px-3 py-2 text-sm text-gray-500">
                {search ? '該当するユーザーがいません' : '選択可能なユーザーがいません'}
              </li>
            ) : (
              filteredUsers.map((user) => (
                <li key={user.id}>
                  <button
                    type="button"
                    onClick={() => handleSelect(user.id)}
                    className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors"
                  >
                    <span>{user.name}</span>
                    <span className="text-gray-400 text-xs ml-1">({user.email})</span>
                    {user.id === currentUserId && (
                      <span className="text-blue-500 text-xs ml-1">- 自分</span>
                    )}
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
      </div>
      {selectedUserIds.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-2">
          {selectedUserIds.map((uid) => {
            const user = users.find((u) => u.id === uid)
            if (!user) return null
            return (
              <span
                key={uid}
                className="inline-flex items-center gap-1 text-xs bg-gray-100 text-gray-700 rounded-full px-2.5 py-1"
              >
                {user.name}
                <button
                  type="button"
                  onClick={() => handleRemove(uid)}
                  className="text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function EnrichmentForm({ onSubmit, onCancel, isSubmitting, users, currentUserId }: EnrichmentFormProps) {
  const [form, setForm] = useState<EnrichmentFormData>({
    serviceName: '',
    keyType: 'pat',
    purpose: '',
    permissions: '',
    ownerTeamName: '',
    ownerTeamId: '',
    sensitivityLevel: 'medium',
    rotationPeriodDays: '',
    identifierHint: '',
    adminUserIds: [],
  })
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [teamsFetchError, setTeamsFetchError] = useState<string | null>(null)

  useEffect(() => {
    async function fetchTeams() {
      try {
        const res = await fetch('/api/teams')
        if (!res.ok) {
          setTeams([])
          setTeamsFetchError('チーム一覧の取得に失敗しました')
          return
        }
        const data = await res.json()
        setTeams(data.items)
        setTeamsFetchError(null)
      } catch (err) {
        setTeams([])
        setTeamsFetchError(`チーム一覧の取得に失敗しました: ${err instanceof Error ? err.message : '不明なエラー'}`)
      }
    }
    fetchTeams()
  }, [])

  function handleChange(field: keyof EnrichmentFormData, value: string) {
    setForm((f) => ({ ...f, [field]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await onSubmit(form)
  }

  return (
    <form onSubmit={handleSubmit} className="border rounded-lg p-5 bg-white space-y-4">
      <h3 className="text-sm font-semibold text-gray-900">Substance 登録</h3>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            サービス名 <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            value={form.serviceName}
            onChange={(e) => handleChange('serviceName', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: Deploy Bot"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            キータイプ <span className="text-red-500">*</span>
          </label>
          <select
            value={form.keyType}
            onChange={(e) => handleChange('keyType', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          >
            {KEY_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">用途</label>
          <input
            type="text"
            value={form.purpose}
            onChange={(e) => handleChange('purpose', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: CI/CD デプロイ用"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">権限</label>
          <input
            type="text"
            value={form.permissions}
            onChange={(e) => handleChange('permissions', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: repo, admin:org"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">オーナーチーム</label>
          <select
            value={form.ownerTeamId}
            onChange={(e) => {
              const selectedTeam = teams.find((t) => t.id === e.target.value)
              setForm((f) => ({
                ...f,
                ownerTeamId: e.target.value,
                ownerTeamName: selectedTeam?.name ?? '',
              }))
            }}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          >
            <option value="">選択してください</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
          {teamsFetchError && (
            <p className="text-xs text-red-500 mt-1">{teamsFetchError}</p>
          )}
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">機密レベル</label>
          <select
            value={form.sensitivityLevel}
            onChange={(e) => handleChange('sensitivityLevel', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          >
            {SENSITIVITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            ローテーション間隔（日）
          </label>
          <input
            type="number"
            min="1"
            value={form.rotationPeriodDays}
            onChange={(e) => handleChange('rotationPeriodDays', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: 90"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">識別ヒント</label>
          <input
            type="text"
            value={form.identifierHint}
            onChange={(e) => handleChange('identifierHint', e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: abcd（末尾4文字）"
          />
        </div>
      </div>

      <AdminUserSelect
        users={users}
        currentUserId={currentUserId}
        selectedUserIds={form.adminUserIds}
        onChange={(ids) => setForm((f) => ({ ...f, adminUserIds: ids }))}
      />

      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
        >
          キャンセル
        </button>
        <button
          type="submit"
          disabled={isSubmitting || !form.serviceName}
          className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
        >
          {isSubmitting ? (
            <span className="flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              登録中...
            </span>
          ) : (
            '登録する'
          )}
        </button>
      </div>
    </form>
  )
}
