'use client'

import { useEffect, useState } from 'react'
// NOTE: integration-schemas（サーバー向け。node:crypto に依存する）からは import しない
import { INTEGRATION_DISPLAY_NAME_MAX } from '@/lib/integration-limits'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { TextField } from '@/components/ui/field'

type RenameIntegrationDialogProps = {
  open: boolean
  onClose: () => void
  integrationId: string
  currentDisplayName: string
  onRenamed: () => void
}

export function RenameIntegrationDialog({
  open,
  onClose,
  integrationId,
  currentDisplayName,
  onRenamed,
}: RenameIntegrationDialogProps) {
  const [displayName, setDisplayName] = useState(currentDisplayName)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // ダイアログを開くたびに現在の名前へ戻す
  useEffect(() => {
    if (open) {
      setDisplayName(currentDisplayName)
      setError(null)
    }
  }, [open, currentDisplayName])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = displayName.trim()
    if (!trimmed) {
      setError('表示名を入力してください')
      return
    }

    setIsSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/integrations/${integrationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: trimmed }),
      })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        setError(typeof data.error === 'string' ? data.error : '名称の変更に失敗しました')
        return
      }
      onRenamed()
      onClose()
    } catch {
      setError('名称の変更に失敗しました')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="表示名を変更" className="max-w-md p-0">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <TextField
          label="表示名"
          required
          maxLength={INTEGRATION_DISPLAY_NAME_MAX}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          hint="接続や認証情報には影響しません。画面上の表示だけが変わります。"
        />

        {error && <ErrorBanner message={error} />}

        <FormFooter onCancel={onClose} submitLabel="保存する" busyLabel="保存中..." isSubmitting={isSaving} />
      </form>
    </Dialog>
  )
}
