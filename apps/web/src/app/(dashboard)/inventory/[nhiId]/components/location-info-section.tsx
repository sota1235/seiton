'use client'

import { LOCATION_ARCHIVED_REASONS, type LocationArchivedReason } from '@seiton/shared'
import { isValidConfigUrl } from '@/lib/utils'
import { ServiceIcon } from '@/components/icons'

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export type LocationInfo = {
  id: string
  identifier: string
  service: { id: string; name: string }
  type: { id: string; name: string }
  path: string
  /** 外部サービス側の設定ページ URL（スキャナ由来の Location のみ設定される） */
  configUrl: string | null
  rawMetadata: unknown
  setterEmail: string | null
  note: string | null
  firstDetectedAt: string
  lastSeenAt: string
  integrationName: string | null
  /** 接続中インテグレーションの管理 Location（セルフインベントリ）の場合の表示情報 */
  managedIntegration?: { id: string; displayName: string } | null
  /** 手動作成の Location（スキャナ由来・システム管理のいずれでもない） */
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
    <section className="border rounded-lg p-5 bg-white">
      <h3 className="text-sm font-semibold text-gray-900 mb-4">Location 情報</h3>
      {location.archivedReason === LOCATION_ARCHIVED_REASONS.API_DISABLED && (
        <p className="mb-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
          設置先の API が無効になったため、アーカイブされました。中のシークレットは残っている可能性があります。残っていれば、API を有効に戻したあとのスキャンで復元されます
        </p>
      )}
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
        <div className="min-w-0">
          <dt className="text-gray-500">識別子</dt>
          <dd className="font-mono text-gray-900 mt-0.5 break-all">{location.identifier}</dd>
        </div>
        <div>
          <dt className="text-gray-500">サービス</dt>
          <dd className="text-gray-900 mt-0.5">
            <span className="inline-flex items-center gap-1.5">
              <ServiceIcon serviceName={location.service.name} />
              {location.service.name}
            </span>
            {location.integrationName && (
              <span className="text-gray-400 ml-1">({location.integrationName})</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">タイプ</dt>
          <dd className="text-gray-900 mt-0.5">{location.type.name}</dd>
        </div>
        <div>
          <dt className="text-gray-500">パス</dt>
          <dd className="font-mono text-xs text-gray-900 mt-0.5 break-all">{location.path}</dd>
        </div>
        {location.configUrl && isValidConfigUrl(location.configUrl) && (
          <div>
            <dt className="text-gray-500">設定ページ</dt>
            <dd className="mt-0.5">
              <a
                href={location.configUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 hover:text-blue-800 hover:underline text-sm"
              >
                外部サービスで開く ↗
              </a>
            </dd>
          </div>
        )}
        <div>
          <dt className="text-gray-500">初回検知</dt>
          <dd className="text-gray-900 mt-0.5">{formatDate(location.firstDetectedAt)}</dd>
        </div>
        <div>
          <dt className="text-gray-500">最終スキャン</dt>
          <dd className="text-gray-900 mt-0.5">{formatDate(location.lastSeenAt)}</dd>
        </div>
        {location.setterEmail && (
          <div>
            <dt className="text-gray-500">セッター</dt>
            <dd className="text-gray-900 mt-0.5">{location.setterEmail}</dd>
          </div>
        )}
        {location.note && (
          <div className="col-span-2 min-w-0">
            <dt className="text-gray-500">Note</dt>
            <dd className="text-gray-900 mt-0.5 whitespace-pre-wrap break-words">{location.note}</dd>
          </div>
        )}
      </dl>
    </section>
  )
}
