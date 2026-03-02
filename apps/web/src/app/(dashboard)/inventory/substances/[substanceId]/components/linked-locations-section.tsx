'use client'

import NextLink from 'next/link'
import { Plus, X } from 'lucide-react'

const INTEGRATION_LABELS: Record<string, string> = {
  github: 'GitHub',
  aws: 'AWS',
  gcp: 'GCP',
  other: 'Other',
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
  onAddLocation?: () => void
  onUnlink?: (locationId: string) => void
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function LinkedLocationsSection({ locations, onAddLocation, onUnlink }: LinkedLocationsSectionProps) {
  return (
    <section className="border rounded-lg p-5 bg-white">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-gray-900">
          紐付けされた Location
          {locations.length > 0 && (
            <span className="ml-1.5 text-xs text-gray-400 font-normal">({locations.length})</span>
          )}
        </h3>
        {onAddLocation && (
          <button
            onClick={onAddLocation}
            className="flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Location を追加
          </button>
        )}
      </div>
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
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-gray-400">{formatDate(loc.lastSeenAt)}</span>
                {onUnlink && (
                  <button
                    onClick={() => onUnlink(loc.id)}
                    className="text-gray-400 hover:text-red-500 transition-colors"
                    title="紐付けを解除"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
