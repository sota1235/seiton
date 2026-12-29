'use client'

import { useState } from 'react'
import { DEFAULT_OWNER_LABEL_KEYS, OWNER_LABEL_KEY_MAX_LENGTH, type OwnerLabelKeys } from '@seiton/shared'
import { Dialog } from '@/components/dialog'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { TextField } from '@/components/ui/field'
import { apiErrorMessage } from '@/lib/api-error'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'

/** どちらも未設定なら既定のキーを入れておく。片方だけ設定済みなら、もう片方は意図して空にしたもの */
function initialKeys({ team, admin }: OwnerLabelKeys) {
  return team === null && admin === null ? DEFAULT_OWNER_LABEL_KEYS : { team: team ?? '', admin: admin ?? '' }
}

/** Location のオーナーチームと管理者を、接続先のどのラベルから読み取るかを変えるダイアログ */
export function OwnerLabelsDialog({
  open,
  onClose,
  integrationId,
  integrationType,
  currentKeys,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  integrationId: string
  integrationType: string
  currentKeys: OwnerLabelKeys
  onSaved: () => void
}) {
  const [team, setTeam] = useState<string>(initialKeys(currentKeys).team)
  const [admin, setAdmin] = useState<string>(initialKeys(currentKeys).admin)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 開くたびに保存済みの値（未設定なら既定のキー）へ戻す（編集途中で閉じた内容を持ち越さない）
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setTeam(initialKeys(currentKeys).team)
      setAdmin(initialKeys(currentKeys).admin)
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
        body: JSON.stringify({ config: { teamLabelKey: team, adminLabelKey: admin } }),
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
    <Dialog open={open} onClose={onClose} title="ラベルから自動で設定" className="max-w-lg p-0">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <DocsLink slug="integrations/owner-labels" label="ラベルの付け方を見る" />
        <TextField
          label="チームのラベル"
          value={team}
          onChange={(e) => setTeam(e.target.value)}
          maxLength={OWNER_LABEL_KEY_MAX_LENGTH}
          placeholder={DEFAULT_OWNER_LABEL_KEYS.team}
          className="font-mono"
          hint="値と同じ名前のチームを、Location のオーナーチームにします。"
        />
        <TextField
          label="管理者のラベル"
          value={admin}
          onChange={(e) => setAdmin(e.target.value)}
          maxLength={OWNER_LABEL_KEY_MAX_LENGTH}
          placeholder={DEFAULT_OWNER_LABEL_KEYS.admin}
          className="font-mono"
          hint="値とメールアドレスが一致するユーザーを、Location の管理者にします。"
        />
        <p className="text-sm text-muted-foreground">
          {integrationType !== 'gcp' && `ここでのラベルは、${INTEGRATION_TYPE_LABELS[integrationType]} のタグを指します。`}
          次回のスキャンで反映します。空にした項目は、ラベルから設定した分を外します。
        </p>
        {error && <ErrorBanner message={error} />}
        <FormFooter onCancel={onClose} submitLabel="保存する" busyLabel="保存中..." isSubmitting={isSaving} />
      </form>
    </Dialog>
  )
}
