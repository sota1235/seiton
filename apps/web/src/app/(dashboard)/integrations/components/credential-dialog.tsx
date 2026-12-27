'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { AnthropicCredentialForm, CloudflareCredentialForm, DevinCredentialForm, GCPCredentialForm, GitHubCredentialForm, OnePasswordCredentialForm, OpenAICredentialForm } from './credential-forms'

// フォームを持つ種別の一覧。フォームの分岐を追加したらここにも追加する
// （追加し忘れるとフォームと「未サポート」文言が同時に表示される）
const SUPPORTED_CREDENTIAL_FORM_TYPES: string[] = ['gcp', 'github', 'github_issues', 'cloudflare', 'anthropic', 'onepassword', 'openai', 'devin']

type CredentialDialogProps = {
  open: boolean
  onClose: () => void
  integrationId: string
  integrationType: string
  hasExistingCredential: boolean
  /** Claude のフォームで、キーレスを選べるようにするか */
  anthropicKeylessEnabled?: boolean
  onSaved: () => void
}

export function CredentialDialog({
  open,
  onClose,
  integrationId,
  integrationType,
  hasExistingCredential,
  anthropicKeylessEnabled = false,
  onSaved,
}: CredentialDialogProps) {
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 開くたびにフォームを再マウントし、前回入力した秘密情報をメモリ上に残さない
  const [formKey, setFormKey] = useState(0)

  // 開閉に合わせた state の調整はレンダー中に行う（effect 内の setState を避ける）
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setError(null)
    } else {
      // 閉じた時点でフォームを再マウントする。開いた時に破棄する方式だと
      // 入力済みの秘密情報が閉じている間ずっと state に残ってしまう
      setFormKey((k) => k + 1)
    }
  }

  async function handleSubmit(formData: Record<string, unknown>) {
    setIsSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/integrations/${integrationId}/credential`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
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

  async function handleDelete() {
    const consequence = integrationType === 'github_issues' ? 'Issue を作成できなくなります。' : 'スキャン実行時にエラーになります。'
    if (!confirm(`認証情報を削除しますか？${consequence}`)) return
    setIsDeleting(true)
    setError(null)
    try {
      const res = await fetch(`/api/integrations/${integrationId}/credential`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        setError(typeof data.error === 'string' ? data.error : '削除に失敗しました')
        return
      }
      onSaved()
      onClose()
    } catch {
      setError('削除に失敗しました')
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={hasExistingCredential ? '認証情報を更新' : '認証情報を設定'}
      className="max-w-lg p-0"
    >
      <div className="p-5 space-y-4">
        {hasExistingCredential && (
          <p className="text-sm text-muted-foreground">
            保存済みの認証情報は表示できません。入力した内容で全項目が上書きされます。
          </p>
        )}
        {integrationType === 'gcp' && (
          <GCPCredentialForm
            key={formKey}
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
          />
        )}
        {(integrationType === 'github' || integrationType === 'github_issues') && (
          <GitHubCredentialForm
            key={formKey}
            credentialType={integrationType}
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
          />
        )}
        {integrationType === 'cloudflare' && (
          <CloudflareCredentialForm
            key={formKey}
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
          />
        )}
        {integrationType === 'onepassword' && (
          <OnePasswordCredentialForm
            key={formKey}
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
          />
        )}
        {integrationType === 'anthropic' && (
          <AnthropicCredentialForm
            key={formKey}
            keylessEnabled={anthropicKeylessEnabled}
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
          />
        )}
        {integrationType === 'openai' && (
          <OpenAICredentialForm
            key={formKey}
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
          />
        )}
        {integrationType === 'devin' && (
          <DevinCredentialForm
            key={formKey}
            onSubmit={handleSubmit}
            isSaving={isSaving}
            error={error}
          />
        )}
        {!SUPPORTED_CREDENTIAL_FORM_TYPES.includes(integrationType) && (
          <p className="text-sm text-muted-foreground">
            このインテグレーションタイプの認証情報設定はまだサポートされていません。
          </p>
        )}
      </div>

      {hasExistingCredential && (
        <div className="border-t px-5 py-4">
          <Button variant="danger" size="sm" onClick={handleDelete} busy={isDeleting} busyLabel="削除中...">
            認証情報を削除する
          </Button>
        </div>
      )}
    </Dialog>
  )
}
