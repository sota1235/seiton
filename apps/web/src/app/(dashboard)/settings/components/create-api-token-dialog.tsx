'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { ApiTokenFields, INITIAL_API_TOKEN_INPUT, type ApiTokenInput } from '@/components/api-token-fields'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { Button } from '@/components/ui/button'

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
          <p className="text-sm">
            この値は今しか表示されません。閉じる前に、安全な場所へ保存してください。
          </p>
          <div className="flex items-center gap-2">
            <code
              data-testid="api-token-value"
              className="flex-1 min-w-0 select-all break-all rounded-md bg-muted px-3 py-2 text-xs"
            >
              {createdValue}
            </code>
            <Button icon={copied ? <Check /> : <Copy />} onClick={() => handleCopy(createdValue)}>
              {copied ? 'コピーしました' : 'コピー'}
            </Button>
          </div>
          <div className="flex justify-end">
            <Button variant="primary" onClick={handleClose}>
              完了
            </Button>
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
          submitLabel="発行する"
          busyLabel="発行中..."
          isSubmitting={submitting}
          cancelDisabled={submitting}
          disabled={!input.name.trim()}
        />
      </form>
    </Dialog>
  )
}
