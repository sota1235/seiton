'use client'

import NextLink from 'next/link'

const INTEGRATION_LABELS: Record<string, string> = {
  github: 'GitHub',
  aws: 'AWS',
  gcp: 'GCP',
}

export type LinkedLocation = {
  id: string
  identifier: string
  integrationType: string
  path: string
  lastSeenAt: string
}

export type LinkedLocationsSectionProps = {
  locations: LinkedLocation[]
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function LinkedLocationsSection({ locations }: LinkedLocationsSectionProps) {
  return (
    <section className="border rounded-lg p-5 bg-white">
      <h3 className="text-sm font-semibold text-gray-900 mb-4">
        紐付けされた Location
        {locations.length > 0 && (
          <span className="ml-1.5 text-xs text-gray-400 font-normal">({locations.length})</span>
        )}
      </h3>
      {locations.length === 0 ? (
        <p className="text-sm text-gray-500">紐付けされた Location はありません。</p>
      ) : (
        <div className="space-y-2">
          {locations.map((loc) => (
            <div
              key={loc.id}
              className="flex items-center justify-between p-3 border rounded-md bg-gray-50"
            >
              <div className="flex items-center gap-3">
                <span className="text-xs text-gray-400">
                  {INTEGRATION_LABELS[loc.integrationType] ?? loc.integrationType}
                </span>
                <NextLink
                  href={`/inventory/${loc.id}`}
                  className="text-sm text-blue-600 hover:underline"
                >
                  {loc.identifier}
                </NextLink>
                <span className="text-xs text-gray-400 font-mono truncate max-w-xs">{loc.path}</span>
              </div>
              <span className="text-xs text-gray-400 shrink-0">{formatDate(loc.lastSeenAt)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
