'use client'

import { useState } from 'react'
import { formatIssueLabels, issueLabelsError, parseIssueLabels, type IssueIntegrationType } from '@seiton/shared'
import { apiErrorMessage } from '@/lib/api-error'
import { Dialog } from './dialog'
import { ErrorBanner } from './error-banner'
import { FormFooter } from './form-footer'
import { TextField } from './ui/field'

/** 作成する Issue に付けるラベルを変えるダイアログ。チームの画面と、Issue 連携の接続の画面で使う */
export function IssueLabelsDialog({
  open,
  onClose,
  title,
  label,
  integrationType,
  onSave,
  currentLabels,
  onSaved,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  label: string
  /** Issue を作る先。付けられるラベルの制限が違う */
  integrationType: IssueIntegrationType
  /** 保存する API を呼ぶ */
  onSave: (labels: string[]) => Promise<Response>
  currentLabels: string[]
  onSaved: (labels: string[]) => void
  /** どの Issue に付くかの説明 */
  children: React.ReactNode
}) {
  const [value, setValue] = useState(formatIssueLabels(currentLabels))
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 開くたびに現在の値へ戻す（編集途中で閉じた内容を持ち越さない）
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setValue(formatIssueLabels(currentLabels))
      setError(null)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const labels = parseIssueLabels(value)
    const invalid = issueLabelsError(integrationType, labels)
    if (invalid) {
      setError(invalid)
      return
    }
    setIsSaving(true)
    setError(null)
    try {
      const res = await onSave(labels)
      if (!res.ok) {
        setError(await apiErrorMessage(res, '保存に失敗しました'))
        return
      }
      onSaved(labels)
      onClose()
    } catch {
      setError('保存に失敗しました')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={title} className="max-w-lg p-0">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <p className="text-sm text-muted-foreground">{children}</p>
        <TextField
          label={label}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="security, team:platform"
          className="font-mono"
          hint="複数のラベルは「,」で区切ります。作成済みの Issue は変わりません。"
        />
        {error && <ErrorBanner message={error} />}
        <FormFooter onCancel={onClose} submitLabel="保存する" busyLabel="保存中..." isSubmitting={isSaving} />
      </form>
    </Dialog>
  )
}
