'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import {
  API_TOKEN_DEFAULT_EXPIRES_IN_DAYS,
  API_TOKEN_MAX_EXPIRES_IN_DAYS,
  API_TOKEN_NAME_MAX_LENGTH,
  API_TOKEN_SCOPES,
  type ApiTokenScope,
} from '@seiton/shared'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { API_TOKEN_SCOPE_LABELS } from './api-token-list'

const EXPIRES_IN_DAYS_OPTIONS = [30, API_TOKEN_DEFAULT_EXPIRES_IN_DAYS, 180, API_TOKEN_MAX_EXPIRES_IN_DAYS]
const FIELD_CLASS = 'w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700'
const LABEL_CLASS = 'block text-sm font-medium text-gray-700 mb-1'

export type CreateApiTokenInput = { name: string; scope: ApiTokenScope; expiresInDays: number }
export type CreateApiTokenResult = { ok: true; value: string } | { ok: false; error: string }

export type CreateApiTokenDialogProps = {
  open: boolean
  onClose: () => void
  onCreate: (input: CreateApiTokenInput) => Promise<CreateApiTokenResult>
}

/** API トークンの発行ダイアログ。発行後は同じダイアログの中で値を 1 回だけ表示する */
export function CreateApiTokenDialog({ open, onClose, onCreate }: CreateApiTokenDialogProps) {
  const [name, setName] = useState('')
  const [scope, setScope] = useState<ApiTokenScope>('read')
  const [expiresInDays, setExpiresInDays] = useState(API_TOKEN_DEFAULT_EXPIRES_IN_DAYS)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [createdValue, setCreatedValue] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  function handleClose() {
    // 発行中に閉じると、値を見られないままトークンだけが残る
    if (submitting) return
    setName('')
    setScope('read')
    setExpiresInDays(API_TOKEN_DEFAULT_EXPIRES_IN_DAYS)
    setError(null)
    setCreatedValue(null)
    setCopied(false)
    onClose()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    const result = await onCreate({ name: name.trim(), scope, expiresInDays })
    setSubmitting(false)
    if (result.ok) setCreatedValue(result.value)
    else setError(result.error)
  }

  async function handleCopy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch {
      setError('コピーできませんでした。値を選択してコピーしてください。')
    }
  }

  if (createdValue !== null) {
    return (
      <Dialog open={open} onClose={handleClose} title="API トークンを発行しました">
        <div className="p-5 space-y-4">
          {error && <ErrorBanner message={error} />}
          <p className="text-sm text-gray-600">
            この値は今しか表示されません。閉じる前に、安全な場所へ保存してください。
          </p>
          <div className="flex items-center gap-2">
            <code
              data-testid="api-token-value"
              className="flex-1 min-w-0 text-xs bg-gray-50 border rounded px-3 py-2 break-all select-all"
            >
              {createdValue}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(createdValue)}
              className="flex items-center gap-1 text-sm px-3 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'コピーしました' : 'コピー'}
            </button>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleClose}
              className="text-sm px-4 py-2 rounded text-white bg-gray-900 hover:bg-gray-700 transition-colors"
            >
              完了
            </button>
          </div>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog open={open} onClose={handleClose} title="API トークンを発行">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        {error && <ErrorBanner message={error} />}
        <div>
          <label htmlFor="api-token-name" className={LABEL_CLASS}>名前</label>
          <input
            id="api-token-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例: claude-code on macbook"
            className={FIELD_CLASS}
            maxLength={API_TOKEN_NAME_MAX_LENGTH}
          />
        </div>
        <div>
          <label htmlFor="api-token-scope" className={LABEL_CLASS}>スコープ</label>
          <select
            id="api-token-scope"
            value={scope}
            onChange={(e) => setScope(e.target.value as ApiTokenScope)}
            className={FIELD_CLASS}
          >
            {API_TOKEN_SCOPES.map((s) => (
              <option key={s} value={s}>{API_TOKEN_SCOPE_LABELS[s]}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="api-token-expires" className={LABEL_CLASS}>有効期限</label>
          <select
            id="api-token-expires"
            value={expiresInDays}
            onChange={(e) => setExpiresInDays(Number(e.target.value))}
            className={FIELD_CLASS}
          >
            {EXPIRES_IN_DAYS_OPTIONS.map((days) => (
              <option key={days} value={days}>{days} 日</option>
            ))}
          </select>
        </div>
        <FormFooter
          onCancel={handleClose}
          submitLabel="発行"
          busyLabel="発行中..."
          isSubmitting={submitting}
          cancelDisabled={submitting}
          disabled={!name.trim()}
        />
      </form>
    </Dialog>
  )
}
