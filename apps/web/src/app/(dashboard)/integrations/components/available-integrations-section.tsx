'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { ISSUE_INTEGRATION_TYPE, type IntegrationType } from '@seiton/shared'
import { IntegrationIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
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
  {
    type: 'openai',
    description: 'プロジェクトの API キー / Admin API Key をスキャン',
  },
  {
    type: 'devin',
    description: 'Devin の Secrets / Service User API Key をスキャン',
  },
  {
    type: ISSUE_INTEGRATION_TYPE,
    description: 'Task の要対応から Issue を作成（スキャンはしない）',
  },
]

export function AvailableIntegrationsSection({
  awsExternalId,
  hasIssueIntegration = false,
  anthropicKeylessEnabled = false,
}: {
  awsExternalId: string
  /** Issue 用の接続は 1 組織に 1 つのため、接続済みなら候補に出さない */
  hasIssueIntegration?: boolean
  anthropicKeylessEnabled?: boolean
}) {
  const router = useRouter()
  const [dialogType, setDialogType] = useState<IntegrationType | null>(null)

  return (
    <Section title="利用可能なインテグレーション" className="mt-8">
      <ul className="-mx-5 -mb-5 divide-y border-t">
        {availableIntegrations.filter(({ type }) => type !== ISSUE_INTEGRATION_TYPE || !hasIssueIntegration).map((integration) => (
          <li
            key={integration.type}
            data-testid="available-integration"
            className="flex items-center justify-between gap-3 px-5 py-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <IntegrationIcon type={integration.type} className="h-6 w-6 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium">{INTEGRATION_TYPE_LABELS[integration.type]}</p>
                <p className="text-xs text-muted-foreground">{integration.description}</p>
              </div>
            </div>
            <Button size="sm" onClick={() => setDialogType(integration.type)}>
              接続する
            </Button>
          </li>
        ))}
      </ul>

      {dialogType && (
        <CreateIntegrationDialog
          open={dialogType !== null}
          onClose={() => setDialogType(null)}
          integrationType={dialogType}
          onCreated={() => router.refresh()}
          awsExternalId={awsExternalId}
          anthropicKeylessEnabled={anthropicKeylessEnabled}
        />
      )}
    </Section>
  )
}
