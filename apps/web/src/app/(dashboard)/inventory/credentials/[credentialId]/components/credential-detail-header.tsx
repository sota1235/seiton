'use client'

import {
  ARCHIVE_BLOCKED_BY_ISSUER_MESSAGE,
  isArchiveBlockedByIssuer,
} from '@seiton/shared'
import { ServiceIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page'
import { CredentialStatusBadges } from '../../../components/credential-status-badges'
import { ManagedBadge } from '@/components/managed-badge'

export type CredentialDetailHeaderProps = {
  /** 任意の表示名。未設定ならサービスとキータイプを見出しにする */
  name?: string | null
  serviceName: string
  keyTypeName: string
  status: string
  issuerStatus?: string | null
  issuerMissingSince?: string | null
  plannedAction?: string | null
  /** 発行元同期対象（発行元に存在するうちはアーカイブ不可）かどうかの判定に使う */
  sourceIntegrationId?: string | null
  /** 由来のインテグレーションの status。切断済みなら同期が止まっているためガードを外す */
  sourceIntegrationStatus?: string | null
  /** 接続中インテグレーションの管理 Credential の場合、その表示情報（アーカイブを無効化する） */
  managedIntegration?: { id: string; displayName: string } | null
  onEdit: () => void
  onArchive: () => void
  onRestore: () => void
  /** 廃止予定の宣言を設定・解除する（null 渡しで解除） */
  onSetPlannedAction: (next: 'revoke' | null) => void
  /** 新しいキーに引き継ぐ。引き継げない（入れ替え済み・権限なしなど）ときは渡さない */
  onReplace?: () => void
}

export function CredentialDetailHeader({
  name = null,
  serviceName,
  keyTypeName,
  status,
  issuerStatus = null,
  issuerMissingSince = null,
  plannedAction = null,
  sourceIntegrationId = null,
  sourceIntegrationStatus = null,
  managedIntegration,
  onEdit,
  onArchive,
  onRestore,
  onSetPlannedAction,
  onReplace,
}: CredentialDetailHeaderProps) {
  // 発行元同期対象は、発行元で失効または消失が確認できるまでアーカイブ不可（spec-inventory-lifecycle.md §7）。
  // 判定はサービス層（409）と同じ関数を使う
  const blockedByIssuer = isArchiveBlockedByIssuer({
    sourceIntegrationId,
    sourceIntegrationStatus,
    issuerStatus,
    issuerMissingSince,
  })
  const archiveDisabledReason = managedIntegration
    ? `インテグレーション「${managedIntegration.displayName}」の接続中はアーカイブできません。切断は インテグレーション管理 から行えます`
    : blockedByIssuer
      ? ARCHIVE_BLOCKED_BY_ISSUER_MESSAGE
      : undefined

  return (
    <PageHeader
      title={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <ServiceIcon serviceName={serviceName} className="h-5 w-5 shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{name ?? `${serviceName} / ${keyTypeName}`}</span>
        </span>
      }
      badges={
        <>
          <CredentialStatusBadges credential={{ status, issuerStatus, issuerMissingSince, plannedAction }} />
          {managedIntegration && <ManagedBadge integrationName={managedIntegration.displayName} />}
        </>
      }
      actions={
        <>
          <Button onClick={onEdit}>編集する</Button>
          {onReplace && <Button onClick={onReplace}>新しいキーに引き継ぐ</Button>}
          {status === 'archived' ? (
            <Button onClick={onRestore}>復元する</Button>
          ) : (
            <>
              <Button
                onClick={() => onSetPlannedAction(plannedAction === 'revoke' ? null : 'revoke')}
                title="台帳上の予約です。発行元での失効を検知するまで督促タスクに表示されます"
              >
                {plannedAction === 'revoke' ? '廃止予定を取り消す' : '廃止予定にする'}
              </Button>
              <Button
                variant="danger"
                onClick={onArchive}
                disabled={archiveDisabledReason !== undefined}
                title={archiveDisabledReason}
              >
                アーカイブする
              </Button>
            </>
          )}
        </>
      }
    />
  )
}
