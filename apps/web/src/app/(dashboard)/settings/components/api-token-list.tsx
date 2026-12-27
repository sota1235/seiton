'use client'

import type { ApiTokenScope } from '@seiton/shared'
import { API_TOKEN_SCOPE_LABELS } from '@/components/api-token-fields'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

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
    return <p className="text-sm text-muted-foreground">API トークンはまだありません。</p>
  }

  return (
    <ul className="-mx-5 -mb-5 divide-y border-t">
      {tokens.map((token) => {
        const status = resolveStatus(token)
        const isActive = status === '有効'
        return (
          <li key={token.id} data-testid="api-token-row" className="flex items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-sm font-medium [overflow-wrap:anywhere]">{token.name}</span>
                <code className="text-xs text-muted-foreground">…{token.identifierHint}</code>
                {!isActive && <Badge>{status}</Badge>}
              </div>
              <p className="mt-0.5 flex flex-wrap gap-x-4 text-xs text-muted-foreground">
                {showOwner && <span>{token.user.name}</span>}
                <span>{API_TOKEN_SCOPE_LABELS[token.scope]}</span>
                <span>有効期限 {formatDate(token.expiresAt)}</span>
                <span>最終使用 {token.lastUsedAt ? formatDate(token.lastUsedAt) : 'なし'}</span>
              </p>
            </div>
            {isActive && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => onRevoke(token)}
                aria-label={`${token.name} を失効する`}
              >
                失効する
              </Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
