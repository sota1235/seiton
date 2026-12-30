'use client'

import { LOCATION_ARCHIVED_REASONS, type LocationArchivedReason } from '@seiton/shared'
import { formatDateTime, isValidConfigUrl } from '@/lib/utils'
import { ExternalLink } from '@/components/external-link'
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list'
import { Section } from '@/components/ui/section'
import { ServiceIcon } from '@/components/icons'

export type LocationInfo = {
  id: string
  /** 任意の表示名。未設定なら識別子を名前の代わりに出す */
  name: string | null
  identifier: string
  service: { id: string; name: string }
  type: { id: string; name: string }
  path: string
  /** 外部サービス側の設定ページ URL（スキャナ由来の Location のみ設定される） */
  configUrl: string | null
  rawMetadata: unknown
  setterEmail: string | null
  /** 接続先のラベルから決めたオーナーチーム */
  ownerTeamName?: string | null
  note: string | null
  firstDetectedAt: string
  lastSeenAt: string
  integrationName: string | null
  /** 接続中インテグレーションの管理 Location（セルフインベントリ）の場合の表示情報 */
  managedIntegration?: { id: string; displayName: string } | null
  /** 名前以外の編集とアーカイブができるか（スキャナ由来・システム管理のいずれでもない） */
  isManual: boolean
  /** アーカイブ済みの場合の時刻（null = 稼働中） */
  archivedAt?: string | null
  /** スキャナがアーカイブした理由。案内が必要なものだけ入る */
  archivedReason?: LocationArchivedReason | null
}

export type LocationInfoSectionProps = {
  location: LocationInfo
}

export function LocationInfoSection({ location }: LocationInfoSectionProps) {
  return (
    <Section title="Location 情報">
      {location.archivedReason === LOCATION_ARCHIVED_REASONS.API_DISABLED && (
        <p className="mb-4 rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning">
          設置先の API が無効になったため、アーカイブされました。中のシークレットは残っている可能性があります。残っていれば、API を有効に戻したあとのスキャンで復元されます
        </p>
      )}
      <DescriptionList>
        {/* 名前がなければ、識別子は見出しに出ている */}
        {location.name && (
          <DescriptionItem term="識別子" className="[overflow-wrap:anywhere]">
            {location.identifier}
          </DescriptionItem>
        )}
        <DescriptionItem term="サービス">
          <span className="inline-flex items-center gap-1.5">
            <ServiceIcon serviceName={location.service.name} />
            {location.service.name}
          </span>
        </DescriptionItem>
        <DescriptionItem term="タイプ">{location.type.name}</DescriptionItem>
        {location.path && (
          <DescriptionItem term="パス" className="font-mono text-xs">
            {location.path}
          </DescriptionItem>
        )}
        {location.integrationName && (
          <DescriptionItem term="インテグレーション">{location.integrationName}</DescriptionItem>
        )}
        {location.configUrl && isValidConfigUrl(location.configUrl) && (
          <DescriptionItem term="設定ページ">
            <ExternalLink href={location.configUrl}>外部サービスで開く</ExternalLink>
          </DescriptionItem>
        )}
        <DescriptionItem term="初回検知">{formatDateTime(location.firstDetectedAt)}</DescriptionItem>
        <DescriptionItem term="最終スキャン">{formatDateTime(location.lastSeenAt)}</DescriptionItem>
        {location.setterEmail && <DescriptionItem term="設定者">{location.setterEmail}</DescriptionItem>}
        {location.ownerTeamName && <DescriptionItem term="オーナーチーム">{location.ownerTeamName}</DescriptionItem>}
        {location.note && (
          <DescriptionItem term="Note" wide className="whitespace-pre-wrap">
            {location.note}
          </DescriptionItem>
        )}
      </DescriptionList>
    </Section>
  )
}
