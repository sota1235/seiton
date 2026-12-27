'use client'

import { useState } from 'react'
import type { AWSRegionSetting } from '@seiton/shared'
import { Dialog } from '@/components/dialog'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { TextField } from '@/components/ui/field'
import { AWSExternalIdField, AWSRegionsField, awsRegionsInput, awsRegionsValue } from './credential-forms'

type AWSConfigDialogProps = {
  open: boolean
  onClose: () => void
  integrationId: string
  currentRoleArn: string | null
  currentRegions: AWSRegionSetting
  externalId: string
  onSaved: () => void
}

/**
 * AWS の接続設定（IAM ロール ARN / リージョン）の編集ダイアログ。
 *
 * AWS はキーを預からないため認証情報ダイアログを持たず、接続設定の修正手段が
 * ここだけになる。入力値はどちらも非秘密なので、現在の値を初期表示する
 * （秘密情報を再表示しない認証情報ダイアログとは扱いが異なる）。
 */
export function AWSConfigDialog({
  open,
  onClose,
  integrationId,
  currentRoleArn,
  currentRegions,
  externalId,
  onSaved,
}: AWSConfigDialogProps) {
  const [roleArn, setRoleArn] = useState(currentRoleArn ?? '')
  const [regions, setRegions] = useState(() => awsRegionsInput(currentRegions))
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 開いた時点の値へ戻す（編集途中で閉じた内容を持ち越さない）。開いている間は、スキャンの完了などで
  // 画面が再取得されても戻さない。effect ではなくレンダー中に行い、古い値が一瞬見えるのを防ぐ
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setRoleArn(currentRoleArn ?? '')
      setRegions(awsRegionsInput(currentRegions))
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
        body: JSON.stringify({ config: { roleArn: roleArn.trim(), regions: awsRegionsValue(regions) } }),
      })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        setError(typeof data.error === 'string' ? data.error : '保存に失敗しました')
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
    <Dialog open={open} onClose={onClose} title="接続設定を編集" className="max-w-lg p-0">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <DocsLink slug="integrations/aws" label="IAM ロールの作成とセットアップ手順を見る" />

        <AWSExternalIdField externalId={externalId} />

        <TextField
          label="IAM ロール ARN"
          required
          value={roleArn}
          onChange={(e) => setRoleArn(e.target.value)}
          placeholder="arn:aws:iam::123456789012:role/seiton-scanner"
          className="font-mono"
        />
        <AWSRegionsField
          value={regions}
          onChange={setRegions}
          hint="1 行に 1 つ入力します。外したリージョンで検出した Location は、次回のスキャンでアーカイブされます。"
        />

        {error && <ErrorBanner message={error} />}

        <FormFooter onCancel={onClose} submitLabel="保存する" busyLabel="保存中..." isSubmitting={isSaving} />
      </form>
    </Dialog>
  )
}
