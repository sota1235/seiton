'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { IntegrationType } from '@seiton/shared'
import { IntegrationIcon } from '@/components/icons'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'
import { CreateIntegrationDialog } from './create-integration-dialog'

// 表示名は INTEGRATION_TYPE_LABELS（接続ダイアログの初期表示名と同じソース）から引く
const availableIntegrations: { type: IntegrationType; description: string }[] = [
  {
    type: 'github',
    description: 'Actions Secrets / Organization Secrets をスキャン',
  },
  {
    type: 'gcp',
    description: 'サービスアカウントキー / IAM をスキャン',
  },
  {
    type: 'aws',
    description: 'Secrets Manager / IAM Access Key をスキャン',
  },
  {
    type: 'cloudflare',
    description: 'Workers Secrets / Account API Token をスキャン',
  },
  {
    type: 'onepassword',
    description: '同期タグを付けた Vault アイテムをスキャン（承認したものだけ同期）',
  },
  {
    type: 'anthropic',
    description: 'Claude Console の API キーをスキャン（状態を同期）',
  },
]

export function AvailableIntegrationsSection({
  awsExternalId,
}: {
  /** この組織の AWS 外部 ID（サーバがセッションの組織から導出した値） */
  awsExternalId: string
}) {
  const router = useRouter()
  const [dialogType, setDialogType] = useState<IntegrationType | null>(null)

  return (
    <div className="mt-8">
      <h3 className="text-sm font-semibold text-gray-700 mb-3">利用可能なインテグレーション</h3>
      <div className="space-y-3">
        {availableIntegrations.map((integration) => (
          <div
            key={integration.type}
            data-testid="available-integration"
            className="flex items-center justify-between p-4 border rounded-lg bg-white"
          >
            <div className="flex items-center gap-3">
              <IntegrationIcon type={integration.type} className="w-6 h-6" />
              <div>
                <p className="text-sm font-medium">{INTEGRATION_TYPE_LABELS[integration.type]}</p>
                <p className="text-xs text-muted-foreground">{integration.description}</p>
              </div>
            </div>
            <button
              onClick={() => setDialogType(integration.type)}
              className="px-3 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 transition-colors"
            >
              接続する
            </button>
          </div>
        ))}
      </div>

      {dialogType && (
        <CreateIntegrationDialog
          open={dialogType !== null}
          onClose={() => setDialogType(null)}
          integrationType={dialogType}
          onCreated={() => router.refresh()}
          awsExternalId={awsExternalId}
        />
      )}
    </div>
  )
}
