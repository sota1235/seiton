'use client'

import { useState } from 'react'
import { formatIssueLabels, type IssueDestination, type IssueIntegrationType } from '@seiton/shared'
import { ExternalLink } from '@/components/external-link'
import { IntegrationIcon } from '@/components/icons'
import { IssueLabelsDialog } from '@/components/issue-labels-dialog'
import { Button } from '@/components/ui/button'
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'

export type TeamIssueLabelsValue = { integrationType: IssueIntegrationType; labels: string[] }
export type TeamIssueLabelsItem = TeamIssueLabelsValue & { destination: IssueDestination | null }

/** 接続中の Issue 連携ごとに、Issue の作成先とチームのラベルを並べる */
export function TeamIssueLabels({
  items,
  canManage,
  onSave,
  onSaved,
}: {
  items: TeamIssueLabelsItem[]
  canManage: boolean
  onSave: (value: TeamIssueLabelsValue) => Promise<Response>
  onSaved: (value: TeamIssueLabelsValue) => void
}) {
  const [editingType, setEditingType] = useState<IssueIntegrationType | null>(null)

  return (
    <>
      <ul className="divide-y" aria-label="Issue のラベル">
        {items.map(({ integrationType, destination, labels }) => (
          <li key={integrationType} className="flex items-start gap-3 py-3 last:pb-0">
            <IntegrationIcon type={integrationType} className="size-5 shrink-0" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">{INTEGRATION_TYPE_LABELS[integrationType]}</p>
              <DescriptionList className="mt-3">
                <DescriptionItem term="作成先">
                  {destination && (
                    <ExternalLink href={destination.url} className="font-mono">{destination.name}</ExternalLink>
                  )}
                </DescriptionItem>
                <DescriptionItem term="ラベル" className="font-mono">{formatIssueLabels(labels)}</DescriptionItem>
              </DescriptionList>
            </div>
            {canManage && (
              <Button
                size="sm"
                aria-label={`${INTEGRATION_TYPE_LABELS[integrationType]} のラベルを変更`}
                onClick={() => setEditingType(integrationType)}
              >
                ラベルを変更
              </Button>
            )}
          </li>
        ))}
      </ul>
      {items.map(({ integrationType, destination, labels }) => (
        <IssueLabelsDialog
          key={integrationType}
          open={editingType === integrationType}
          onClose={() => setEditingType(null)}
          title={`${INTEGRATION_TYPE_LABELS[integrationType]} のラベルを変更`}
          label="ラベル"
          integrationType={integrationType}
          currentLabels={labels}
          onSave={(next) => onSave({ integrationType, labels: next })}
          onSaved={(next) => onSaved({ integrationType, labels: next })}
        >
          {destination && (
            <><span className="font-mono [overflow-wrap:anywhere]">{destination.name}</span> に作成する Issue に付けます。</>
          )}
          空にすると、管理者が決めた既定のラベルを付けます。
        </IssueLabelsDialog>
      ))}
    </>
  )
}
