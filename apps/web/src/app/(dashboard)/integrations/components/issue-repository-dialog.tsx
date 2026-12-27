'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { apiErrorMessage } from '@/lib/api-error'
import { IssueRepositoryField } from './credential-forms'

/** Issue の作成先のリポジトリを変えるダイアログ */
export function IssueRepositoryDialog({
  open,
  onClose,
  integrationId,
  currentRepository,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  integrationId: string
  currentRepository: string
  onSaved: () => void
}) {
  const [repository, setRepository] = useState(currentRepository)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 開くたびに現在の値へ戻す（編集途中で閉じた内容を持ち越さない）
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setRepository(currentRepository)
      setError(null)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setIsSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/integrations/${integrationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: { issueRepository: repository } }),
      })
      if (!res.ok) {
        setError(await apiErrorMessage(res, '保存に失敗しました'))
        return
      }
      onSaved()
      onClose()
    } catch {
      setError('保存に失敗しました')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="リポジトリを変更" className="max-w-lg p-0">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <IssueRepositoryField value={repository} onChange={setRepository} />
        <p className="text-sm text-muted-foreground">作成済みの Issue は、元のリポジトリに残ります。</p>
        {error && <ErrorBanner message={error} />}
        <FormFooter onCancel={onClose} submitLabel="保存する" busyLabel="保存中..." isSubmitting={isSaving} />
      </form>
    </Dialog>
  )
}
