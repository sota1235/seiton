'use client'

import { useEffect, useId, useState } from 'react'
import { Dialog } from '@/components/dialog'
import { DocsLink } from '@/components/docs-link'
import { AWSExternalIdField } from './aws-external-id-field'

type AWSConfigDialogProps = {
  open: boolean
  onClose: () => void
  integrationId: string
  currentRoleArn: string | null
  currentRegion: string | null
  /** この組織の外部 ID。ロールを差し替える場合も、新しいロールの信頼ポリシーに同じ値が要る */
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
  currentRegion,
  externalId,
  onSaved,
}: AWSConfigDialogProps) {
  // 複数インスタンスが同時に存在しうるため、id はインスタンス固有にする
  const roleArnId = useId()
  const regionId = useId()
  const [roleArn, setRoleArn] = useState(currentRoleArn ?? '')
  const [region, setRegion] = useState(currentRegion ?? '')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 開くたびに現在の値へ戻す（編集途中で閉じた内容を持ち越さない）
  useEffect(() => {
    if (open) {
      setRoleArn(currentRoleArn ?? '')
      setRegion(currentRegion ?? '')
      setError(null)
    }
  }, [open, currentRoleArn, currentRegion])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setIsSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/integrations/${integrationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: { roleArn: roleArn.trim(), region: region.trim() } }),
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

        <div>
          <label htmlFor={roleArnId} className="block text-xs font-medium text-gray-600 mb-1">
            IAM ロール ARN <span className="text-red-500">*</span>
          </label>
          <input
            id={roleArnId}
            required
            type="text"
            value={roleArn}
            onChange={(e) => setRoleArn(e.target.value)}
            placeholder="arn:aws:iam::123456789012:role/seiton-scanner"
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
          />
        </div>

        <div>
          <label htmlFor={regionId} className="block text-xs font-medium text-gray-600 mb-1">
            リージョン <span className="text-red-500">*</span>
          </label>
          <input
            id={regionId}
            required
            type="text"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            placeholder="ap-northeast-1"
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
          />
          <p className="text-xs text-gray-400 mt-0.5">
            リージョンを変更すると、変更前のリージョンで検出した Location は次回のスキャンで削除済みになります
          </p>
        </div>

        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="flex items-center gap-2 justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="px-4 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
          >
            {isSaving ? '保存中...' : '保存する'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
