'use client'

import { useEffect, useState } from 'react'
import { Dialog } from '@/components/dialog'
import type { IntegrationType } from '@seiton/shared'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'
import { AnthropicCredentialForm, AWSConfigForm, CloudflareCredentialForm, GCPCredentialForm, GitHubCredentialForm, OnePasswordConnectForm, type OnePasswordConnectPayload } from './credential-forms'

type CreateIntegrationDialogProps = {
  open: boolean
  onClose: () => void
  integrationType: IntegrationType
  onCreated: () => void
  /** この組織の AWS 外部 ID。AWS の接続フォームに表示する */
  awsExternalId: string
}

const defaultDisplayNames = INTEGRATION_TYPE_LABELS

export function CreateIntegrationDialog({
  open,
  onClose,
  integrationType,
  onCreated,
  awsExternalId,
}: CreateIntegrationDialogProps) {
  const [displayName, setDisplayName] = useState(defaultDisplayNames[integrationType] ?? '')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setDisplayName(defaultDisplayNames[integrationType] ?? '')
    setError(null)
  }, [integrationType, open])

  /**
   * 作成 API を呼び、成功したら一覧を更新して true を返す。
   * ダイアログを閉じるかはフォームごとに決める（GCP キーレスは閉じる前に
   * セットアップ手順を表示するため、ここでは閉じない）
   */
  async function create(body: Record<string, unknown>): Promise<boolean> {
    setIsSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: integrationType,
          displayName: displayName.trim() || defaultDisplayNames[integrationType],
          ...body,
        }),
      })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        setError(typeof data.error === 'string' ? data.error : '作成に失敗しました')
        return false
      }
      onCreated()
      return true
    } catch {
      setError('作成に失敗しました')
      return false
    } finally {
      setIsSaving(false)
    }
  }

  async function handleCredentialSubmit(credentialData: Record<string, unknown>) {
    if (await create({ config: {}, credential: credentialData })) onClose()
  }

  // GCP はフォーム側が成功後の遷移（キーレスのセットアップ手順表示 → 閉じる）を制御する
  function handleGCPSubmit(credentialData: Record<string, unknown>): Promise<boolean> {
    return create({ config: {}, credential: credentialData })
  }

  // AWS はキーを預からないため credential ではなく config（非秘密）として送る
  async function handleAWSConfigSubmit(configData: Record<string, unknown>) {
    if (await create({ config: configData })) onClose()
  }

  // 1Password はトークン（credential）と同期タグ等（非秘密の config）を同時に受け取る
  async function handleOnePasswordSubmit(data: OnePasswordConnectPayload) {
    if (await create({ config: data.config, credential: data.credential })) onClose()
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${defaultDisplayNames[integrationType]} を接続`}
      className="max-w-lg p-0"
    >

      <div className="p-5 space-y-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            表示名
          </label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={defaultDisplayNames[integrationType]}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          />
        </div>

        {integrationType === 'gcp' && (
          <GCPCredentialForm
            onSubmit={handleGCPSubmit}
            isSaving={isSaving}
            error={error}
            submitLabel="作成する"
            onFinished={onClose}
          />
        )}
        {integrationType === 'github' && (
          <GitHubCredentialForm
            onSubmit={handleCredentialSubmit}
            isSaving={isSaving}
            error={error}
            submitLabel="作成する"
          />
        )}
        {integrationType === 'aws' && (
          <AWSConfigForm
            onSubmit={handleAWSConfigSubmit}
            isSaving={isSaving}
            error={error}
            submitLabel="作成する"
            externalId={awsExternalId}
          />
        )}
        {integrationType === 'cloudflare' && (
          <CloudflareCredentialForm
            onSubmit={handleCredentialSubmit}
            isSaving={isSaving}
            error={error}
            submitLabel="作成する"
          />
        )}
        {integrationType === 'onepassword' && (
          <OnePasswordConnectForm
            onSubmit={handleOnePasswordSubmit}
            isSaving={isSaving}
            error={error}
            submitLabel="作成する"
          />
        )}
        {integrationType === 'anthropic' && (
          <AnthropicCredentialForm
            onSubmit={handleCredentialSubmit}
            isSaving={isSaving}
            error={error}
            submitLabel="作成する"
          />
        )}
      </div>
    </Dialog>
  )
}
