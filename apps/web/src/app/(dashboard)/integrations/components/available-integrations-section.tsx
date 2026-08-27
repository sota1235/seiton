'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { IntegrationType } from '@seiton/shared'
import { IntegrationIcon } from '@/components/icons'
import { CreateIntegrationDialog } from './create-integration-dialog'

const availableIntegrations: { type: IntegrationType; name: string; description: string }[] = [
  {
    type: 'github',
    name: 'GitHub',
    description: 'Actions Secrets / Organization Secrets をスキャン',
  },
  {
    type: 'gcp',
    name: 'Google Cloud',
    description: 'サービスアカウントキー / IAM をスキャン',
  },
  {
    type: 'aws',
    name: 'AWS',
    description: 'Secrets Manager / IAM Access Key をスキャン',
  },
  {
    type: 'cloudflare',
    name: 'Cloudflare',
    description: 'Workers Secrets / Account API Token をスキャン',
  },
  {
    type: 'onepassword',
    name: '1Password',
    description: '同期タグを付けた Vault アイテムをスキャン（承認したものだけ同期）',
  },
]

export function AvailableIntegrationsSection() {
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
                <p className="text-sm font-medium">{integration.name}</p>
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
        />
      )}
    </div>
  )
}
