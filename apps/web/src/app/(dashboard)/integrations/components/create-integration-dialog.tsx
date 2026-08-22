'use client'

import { useEffect, useState } from 'react'
import { Dialog } from '@/components/dialog'
import type { IntegrationType } from '@seiton/shared'
import { AWSConfigForm, CloudflareCredentialForm, GCPCredentialForm, GitHubCredentialForm, OnePasswordConnectForm, type OnePasswordConnectPayload } from './credential-forms'

type CreateIntegrationDialogProps = {
  open: boolean
  onClose: () => void
  integrationType: IntegrationType
  onCreated: () => void
}

const defaultDisplayNames: Record<string, string> = {
  github: 'GitHub',
  gcp: 'Google Cloud',
  aws: 'AWS',
  cloudflare: 'Cloudflare',
  onepassword: '1Password',
}

export function CreateIntegrationDialog({
  open,
  onClose,
  integrationType,
  onCreated,
}: CreateIntegrationDialogProps) {
  const [displayName, setDisplayName] = useState(defaultDisplayNames[integrationType] ?? '')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setDisplayName(defaultDisplayNames[integrationType] ?? '')
    setError(null)
  }, [integrationType, open])

  async function create(body: Record<string, unknown>) {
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
        return
      }
      onCreated()
      onClose()
    } catch {
      setError('作成に失敗しました')
    } finally {
      setIsSaving(false)
    }
  }

  async function handleCredentialSubmit(credentialData: Record<string, unknown>) {
    await create({ config: {}, credential: credentialData })
  }

  // AWS はキーを預からないため credential ではなく config（非秘密）として送る
  async function handleAWSConfigSubmit(configData: Record<string, unknown>) {
    await create({ config: configData })
  }

  // 1Password はトークン（credential）と同期タグ等（非秘密の config）を同時に受け取る
  async function handleOnePasswordSubmit(data: OnePasswordConnectPayload) {
    await create({ config: data.config, credential: data.credential })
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
            onSubmit={handleCredentialSubmit}
            isSaving={isSaving}
            error={error}
            submitLabel="作成する"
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
      </div>
    </Dialog>
  )
}
