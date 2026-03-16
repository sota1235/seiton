'use client'

const INTEGRATION_LABELS: Record<string, string> = {
  github: 'GitHub',
  aws: 'AWS',
  gcp: 'Google Cloud',
}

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
  integrationType: string
  locationType: string
  path: string
  rawMetadata: unknown
  setterEmail: string | null
  firstDetectedAt: string
  lastSeenAt: string
  integrationName: string | null
}

export type LocationInfoSectionProps = {
  location: LocationInfo
}

export function LocationInfoSection({ location }: LocationInfoSectionProps) {
  return (
    <section className="border rounded-lg p-5 bg-white">
      <h3 className="text-sm font-semibold text-gray-900 mb-4">Location 情報</h3>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
        <div className="min-w-0">
          <dt className="text-gray-500">識別子</dt>
          <dd className="font-mono text-gray-900 mt-0.5 break-all">{location.identifier}</dd>
        </div>
        <div>
          <dt className="text-gray-500">インテグレーション</dt>
          <dd className="text-gray-900 mt-0.5">
            {INTEGRATION_LABELS[location.integrationType] ?? location.integrationType}
            {location.integrationName && (
              <span className="text-gray-400 ml-1">({location.integrationName})</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">種別</dt>
          <dd className="text-gray-900 mt-0.5">{location.locationType}</dd>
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
      </dl>
    </section>
  )
}
