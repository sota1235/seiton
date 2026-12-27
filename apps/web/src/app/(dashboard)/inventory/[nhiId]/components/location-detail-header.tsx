'use client'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page'
import { ManagedBadge } from '@/components/managed-badge'

const SCANNER_MANAGED_HINT = 'スキャナが検出した Location は編集・削除できません'
const MANAGED_HINT =
  'インテグレーション接続中は seiton が自動管理しています。切断すると自動的に解消されます'

export type LocationDetailHeaderProps = {
  identifier: string
  isLinked: boolean
  /** 手動作成の Location のみ編集・アーカイブできる */
  isManual: boolean
  /** アーカイブ済みか（復元ボタンの出し分け） */
  isArchived?: boolean
  /** 接続中インテグレーションの管理 Location（セルフインベントリ）の場合の表示情報 */
  managedIntegration?: { id: string; displayName: string } | null
  onEdit: () => void
  onDelete: () => void
  onRestore?: () => void
}

export function LocationDetailHeader({
  identifier,
  isLinked,
  isManual,
  isArchived = false,
  managedIntegration,
  onEdit,
  onDelete,
  onRestore,
}: LocationDetailHeaderProps) {
  const disabledHint = managedIntegration ? MANAGED_HINT : SCANNER_MANAGED_HINT

  return (
    <PageHeader
      title={identifier}
      badges={
        <>
          {isArchived ? <Badge>アーカイブ済み</Badge> : !isLinked && <Badge tone="warning">未紐付け</Badge>}
          {managedIntegration && <ManagedBadge integrationName={managedIntegration.displayName} />}
        </>
      }
      actions={
        isArchived ? (
          <Button
            onClick={onRestore}
            disabled={!isManual}
            title={isManual ? undefined : 'スキャナが検出した Location は再検出時に自動で復元されます'}
          >
            復元する
          </Button>
        ) : (
          <>
            <Button onClick={onEdit} disabled={!isManual} title={isManual ? undefined : disabledHint}>
              編集する
            </Button>
            <Button variant="danger" onClick={onDelete} disabled={!isManual} title={isManual ? undefined : disabledHint}>
              アーカイブする
            </Button>
          </>
        )
      }
    />
  )
}
