'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { CreateIntegrationDialog } from './create-integration-dialog'

type IntegrationType = 'github' | 'gcp' | 'aws' | 'cloudflare' | 'onepassword'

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
              <IntegrationIcon type={integration.type} />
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

function IntegrationIcon({ type }: { type: IntegrationType }) {
  if (type === 'github') {
    return (
      <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fillRule="evenodd"
          d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
          clipRule="evenodd"
        />
      </svg>
    )
  }

  if (type === 'aws') {
    return (
      <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M7 18a4.5 4.5 0 1 1 .5-8.97A6 6 0 0 1 19 10.5 3.75 3.75 0 0 1 18.25 18H7Z"
          stroke="#FF9900"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
    )
  }

  if (type === 'cloudflare') {
    // Cloudflare icon（ブランドカラーの雲型シルエット）
    return (
      <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M16.2 17.5H5.8a3.3 3.3 0 0 1-.44-6.57 5.5 5.5 0 0 1 10.5-2.06 4.3 4.3 0 0 1 .34 8.63z"
          fill="#F6821F"
        />
        <path
          d="M17.6 17.5h.9a3.5 3.5 0 0 0 .55-6.96 4.6 4.6 0 0 0-1.9-2.68 6.9 6.9 0 0 1 .45 9.64z"
          fill="#FBAD41"
        />
      </svg>
    )
  }

  if (type === 'onepassword') {
    // 1Password icon（ブランドカラーのリング型シルエット）
    return (
      <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="#0572EC" strokeWidth="1.8" />
        <path
          d="M10.7 7.5h2.6v5.2l1.2 1.2-1.2 1.2v1.4h-2.6v-5.2l-1.2-1.2 1.2-1.2V7.5z"
          fill="#0572EC"
        />
      </svg>
    )
  }

  // Google Cloud icon
  return (
    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12.19 5.006l3.697 3.696-1.416 1.417-3.697-3.697L12.19 5.006z"
        fill="#EA4335"
      />
      <path
        d="M19.084 10.11l-3.697 3.697-1.416-1.417 3.697-3.696 1.416 1.416z"
        fill="#4285F4"
      />
      <path
        d="M11.81 18.994l-3.697-3.696 1.416-1.417 3.697 3.697-1.416 1.416z"
        fill="#34A853"
      />
      <path
        d="M4.916 13.89l3.697-3.697 1.416 1.417-3.697 3.696-1.416-1.416z"
        fill="#FBBC05"
      />
    </svg>
  )
}
