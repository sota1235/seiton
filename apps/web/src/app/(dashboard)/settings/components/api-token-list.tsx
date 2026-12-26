'use client'

import { KeyRound } from 'lucide-react'
import type { ApiTokenScope } from '@seiton/shared'

export type ApiTokenItem = {
  id: string
  name: string
  identifierHint: string
  scope: ApiTokenScope
  expiresAt: string
  lastUsedAt: string | null
  revokedAt: string | null
  user: { id: string; name: string }
}

export const API_TOKEN_SCOPE_LABELS: Record<ApiTokenScope, string> = {
  read: '読み取りのみ',
  write: '読み取りと書き込み',
}

export type ApiTokenListProps = {
  tokens: ApiTokenItem[]
  /** 発行者の名前を表示する（admin が組織内の全トークンを見ているとき） */
  showOwner: boolean
  onRevoke: (token: ApiTokenItem) => void
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

function resolveStatus(token: ApiTokenItem): '有効' | '失効済み' | '期限切れ' {
  if (token.revokedAt) return '失効済み'
  return new Date(token.expiresAt).getTime() <= Date.now() ? '期限切れ' : '有効'
}

export function ApiTokenList({ tokens, showOwner, onRevoke }: ApiTokenListProps) {
  if (tokens.length === 0) {
    return (
      <p className="border rounded-lg px-4 py-3 text-sm text-gray-500">API トークンはまだありません。</p>
    )
  }

  return (
    <ul className="border rounded-lg divide-y">
      {tokens.map((token) => {
        const status = resolveStatus(token)
        const isActive = status === '有効'
        return (
          <li key={token.id} data-testid="api-token-row" className="flex items-center gap-3 px-4 py-3">
            <KeyRound className={`w-4 h-4 shrink-0 ${isActive ? 'text-gray-500' : 'text-gray-300'}`} />
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2">
                <span className={`text-sm font-medium break-all ${isActive ? 'text-gray-900' : 'text-gray-400'}`}>
                  {token.name}
                </span>
                <code className="text-xs text-gray-400">…{token.identifierHint}</code>
                <span
                  className={`text-xs rounded px-1.5 py-0.5 ${isActive ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}
                >
                  {status}
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                {showOwner && `${token.user.name} ・ `}
                {API_TOKEN_SCOPE_LABELS[token.scope]} ・ 有効期限 {formatDate(token.expiresAt)} ・ 最終使用{' '}
                {token.lastUsedAt ? formatDate(token.lastUsedAt) : 'なし'}
              </p>
            </div>
            {isActive && (
              <button
                type="button"
                onClick={() => onRevoke(token)}
                aria-label={`${token.name} を失効`}
                className="text-xs px-3 py-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50 transition-colors shrink-0"
              >
                失効
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
