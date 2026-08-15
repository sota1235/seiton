'use client'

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
  rawMetadata: unknown
  setterEmail: string | null
  note: string | null
  firstDetectedAt: string
  lastSeenAt: string
  integrationName: string | null
  /** 手動作成の Location（スキャナ由来ではない） */
  isManual: boolean
}

export type LocationInfoSectionProps = {
  location: LocationInfo
}

export function LocationInfoSection({ location }: LocationInfoSectionProps) {
  return (
    <section className="border rounded-lg p-5 bg-white">
      <h3 className="text-sm font-semibold text-gray-900 mb-4">Location 情報</h3>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
        <div className="min-w-0">
          <dt className="text-gray-500">識別子</dt>
          <dd className="font-mono text-gray-900 mt-0.5 break-all">{location.identifier}</dd>
        </div>
        <div>
          <dt className="text-gray-500">サービス</dt>
          <dd className="text-gray-900 mt-0.5">
            {location.service.name}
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
