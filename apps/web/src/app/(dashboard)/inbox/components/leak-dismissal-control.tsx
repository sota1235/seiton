'use client'

import { useState } from 'react'
import { LEAK_DISMISSAL_NOTE_MAX_LENGTH, LEAK_DISMISSAL_REASONS } from '@seiton/shared'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { Button, type ButtonStyleProps } from '@/components/ui/button'
import { Field, Select, Textarea } from '@/components/ui/field'
import { apiErrorMessage, mutateOrAlert, type SubmitResult } from '@/lib/api-error'
import { LEAK_DISMISSAL_REASON_LABELS, type LeakView } from '@/lib/leak'

export function DismissLeakDialog({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean
  onClose: () => void
  onSubmit: (data: { reason: string; note: string }) => Promise<SubmitResult>
}) {
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setIsSubmitting(true)
    setError(null)
    const result = await onSubmit({ reason, note })
    if (!result.ok) setError(result.error)
    setIsSubmitting(false)
  }

  return (
    <Dialog open={open} onClose={onClose} title="この漏洩を対応不要にする">
      <form className="space-y-4 p-5" onSubmit={handleSubmit}>
        <p className="text-sm">
          タスクから外します。同じキーが別の場所で見つかったときは、もう一度タスクに出します。
        </p>
        {error && <ErrorBanner message={error} />}
        <Field htmlFor="dismiss-reason" label="理由" required>
          <Select id="dismiss-reason" required value={reason} onChange={(event) => setReason(event.target.value)}>
            <option value="" disabled>
              選択してください
            </option>
            {LEAK_DISMISSAL_REASONS.map((value) => (
              <option key={value} value={value}>
                {LEAK_DISMISSAL_REASON_LABELS[value]}
              </option>
            ))}
          </Select>
        </Field>
        <Field htmlFor="dismiss-note" label="メモ">
          <Textarea
            id="dismiss-note"
            rows={3}
            maxLength={LEAK_DISMISSAL_NOTE_MAX_LENGTH}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
        <FormFooter
          onCancel={onClose}
          submitLabel="対応不要にする"
          busyLabel="変更中..."
          isSubmitting={isSubmitting}
          disabled={reason === ''}
        />
      </form>
    </Dialog>
  )
}

export type LeakDismissalControlProps = Pick<ButtonStyleProps, 'size'> & {
  /** places は新しく見つかった順。画面に出している場所だけを対応不要の対象にする */
  leak: Pick<LeakView, 'id' | 'dismissal' | 'places'>
  /** 変更できた後に、最新の状態を読み直す */
  onChanged: () => Promise<void>
}

/** 漏洩したキーを「対応不要」にする、または取り消すボタン */
export function LeakDismissalControl({ leak, onChanged, size }: LeakDismissalControlProps) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [isCanceling, setIsCanceling] = useState(false)
  const url = `/api/leaks/${leak.id}/dismissal`

  async function dismiss(data: { reason: string; note: string }): Promise<SubmitResult> {
    const failure = '対応不要にできませんでした'
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, coveredUntil: leak.places[0]?.firstDetectedAt }),
      })
      if (!res.ok) return { ok: false, error: await apiErrorMessage(res, failure) }
    } catch {
      return { ok: false, error: failure }
    }
    await onChanged()
    setDialogOpen(false)
    return { ok: true }
  }

  async function cancel() {
    setIsCanceling(true)
    if (await mutateOrAlert(url, { method: 'DELETE' }, '取り消せませんでした。')) await onChanged()
    setIsCanceling(false)
  }

  if (leak.dismissal) {
    return (
      <Button size={size} busy={isCanceling} busyLabel="取り消し中..." onClick={cancel}>
        対応不要を取り消す
      </Button>
    )
  }
  return (
    <>
      <Button size={size} onClick={() => setDialogOpen(true)}>
        対応不要にする
      </Button>
      {/* 閉じるたびに入力を初期化する */}
      {dialogOpen && <DismissLeakDialog open onClose={() => setDialogOpen(false)} onSubmit={dismiss} />}
    </>
  )
}
