'use client'

import {
  ARCHIVE_BLOCKED_BY_ISSUER_MESSAGE,
  deriveCredentialDisplayStatus,
  isArchiveBlockedByIssuer,
  type CredentialDisplayStatusKey,
} from '@seiton/shared'
import { ServiceIcon } from '@/components/icons'
import { ManagedBadge } from '@/components/managed-badge'

const STATUS_STYLES: Record<CredentialDisplayStatusKey, string> = {
  active: 'bg-green-50 text-green-700 border-green-200',
  archived: 'bg-gray-100 text-gray-500 border-gray-200',
  issuer_dead: 'bg-red-50 text-red-600 border-red-200',
  issuer_missing: 'bg-amber-50 text-amber-700 border-amber-200',
  planned_revoke: 'bg-orange-50 text-orange-700 border-orange-200',
}

export type CredentialDetailHeaderProps = {
  /** 任意の表示名。未設定ならサービス名を見出しにする */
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
}: CredentialDetailHeaderProps) {
  const display = deriveCredentialDisplayStatus({
    status,
    issuerStatus,
    issuerMissingSince,
    plannedAction,
  })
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
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 mb-6">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
        <ServiceIcon serviceName={serviceName} className="w-5 h-5 shrink-0" />
        <h2 className="text-xl font-bold truncate min-w-0">{name ?? serviceName}</h2>
        {name && <span className="text-sm text-gray-500 shrink-0">{serviceName}</span>}
        <span className="text-xs px-2 py-0.5 rounded border bg-gray-50 text-gray-600 border-gray-200 shrink-0">
          {keyTypeName}
        </span>
        <span
          className={`text-xs font-medium px-2 py-0.5 rounded border shrink-0 ${STATUS_STYLES[display.key]}`}
        >
          {display.label}
        </span>
        {display.badges.map((badge) => (
          <span
            key={badge.key}
            className={`text-xs px-2 py-0.5 rounded border shrink-0 ${STATUS_STYLES[badge.key]}`}
          >
            {badge.label}
          </span>
        ))}
        {managedIntegration && <ManagedBadge integrationName={managedIntegration.displayName} />}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={onEdit}
          className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
        >
          編集
        </button>
        {status === 'archived' ? (
          <button
            onClick={onRestore}
            className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            復元
          </button>
        ) : (
          <>
          <button
            onClick={() => onSetPlannedAction(plannedAction === 'revoke' ? null : 'revoke')}
            title="台帳上の予約です。発行元での失効を検知するまで督促タスクに表示されます"
            className="text-sm px-4 py-2 rounded border border-orange-200 text-orange-700 hover:bg-orange-50 transition-colors"
          >
            {plannedAction === 'revoke' ? '廃止予定を取り消す' : '廃止予定にする'}
          </button>
          <button
            onClick={onArchive}
            disabled={archiveDisabledReason !== undefined}
            title={archiveDisabledReason}
            className="text-sm px-4 py-2 rounded border border-red-200 text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
          >
            アーカイブ
          </button>
          </>
        )}
      </div>
    </div>
  )
}
