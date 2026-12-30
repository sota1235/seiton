'use client'

import { useState } from 'react'
import { formatIssueLabels, type IssueIntegrationType } from '@seiton/shared'
import { IntegrationIcon } from '@/components/icons'
import { IssueLabelsDialog } from '@/components/issue-labels-dialog'
import { Button } from '@/components/ui/button'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'

export type TeamIssueLabelsItem = { integrationType: IssueIntegrationType; labels: string[] }

/** 接続中の Issue 連携ごとに、チームのラベルを 1 行で並べる */
export function TeamIssueLabels({
  items,
  canManage,
  onSave,
  onSaved,
}: {
  items: TeamIssueLabelsItem[]
  canManage: boolean
  onSave: (item: TeamIssueLabelsItem) => Promise<Response>
  onSaved: (item: TeamIssueLabelsItem) => void
}) {
  const [editingType, setEditingType] = useState<IssueIntegrationType | null>(null)

  return (
    <>
      <ul className="divide-y" aria-label="Issue のラベル">
        {items.map(({ integrationType, labels }) => (
          <li key={integrationType} className="flex items-center gap-3 py-3 last:pb-0">
            <IntegrationIcon type={integrationType} className="size-5 shrink-0" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">{INTEGRATION_TYPE_LABELS[integrationType]}</p>
              {labels.length > 0 ? (
                <p className="font-mono [overflow-wrap:anywhere]">{formatIssueLabels(labels)}</p>
              ) : (
                <p className="text-muted-foreground">未設定</p>
              )}
            </div>
            {canManage && (
              <Button
                size="sm"
                aria-label={`${INTEGRATION_TYPE_LABELS[integrationType]} のラベルを変更する`}
                onClick={() => setEditingType(integrationType)}
              >
                変更する
              </Button>
            )}
          </li>
        ))}
      </ul>
      {items.map(({ integrationType, labels }) => (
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
          空にすると、管理者が決めた既定のラベルを付けます。
        </IssueLabelsDialog>
      ))}
    </>
  )
}
