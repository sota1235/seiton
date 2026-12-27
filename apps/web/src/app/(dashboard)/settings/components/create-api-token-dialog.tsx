'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { ApiTokenFields, INITIAL_API_TOKEN_INPUT, type ApiTokenInput } from '@/components/api-token-fields'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'

export type CreateApiTokenResult = { ok: true; value: string } | { ok: false; error: string }

export type CreateApiTokenDialogProps = {
  open: boolean
  onClose: () => void
  onCreate: (input: ApiTokenInput) => Promise<CreateApiTokenResult>
}

/** API トークンの発行ダイアログ。発行後は同じダイアログの中で値を 1 回だけ表示する */
export function CreateApiTokenDialog({ open, onClose, onCreate }: CreateApiTokenDialogProps) {
  const [input, setInput] = useState(INITIAL_API_TOKEN_INPUT)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [createdValue, setCreatedValue] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  function handleClose() {
    // 発行中に閉じると、値を見られないままトークンだけが残る
    if (submitting) return
    setInput(INITIAL_API_TOKEN_INPUT)
    setError(null)
    setCreatedValue(null)
    setCopied(false)
    onClose()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    const result = await onCreate({ ...input, name: input.name.trim() })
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
        <ApiTokenFields value={input} onChange={setInput} />
        <FormFooter
          onCancel={handleClose}
          submitLabel="発行"
          busyLabel="発行中..."
          isSubmitting={submitting}
          cancelDisabled={submitting}
          disabled={!input.name.trim()}
        />
      </form>
    </Dialog>
  )
}
