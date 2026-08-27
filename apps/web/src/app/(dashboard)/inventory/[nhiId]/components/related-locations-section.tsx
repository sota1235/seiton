'use client'

import NextLink from 'next/link'
import { ServiceIcon } from '@/components/icons'
import { formatDate } from '@/lib/utils'

export type RelatedLocation = {
  id: string
  identifier: string
  serviceName: string
  path: string
  lastSeenAt: string
}

export type RelatedLocationsSectionProps = {
  locations: RelatedLocation[]
}

export function RelatedLocationsSection({ locations }: RelatedLocationsSectionProps) {
  return (
    <section className="border rounded-lg p-5 bg-white">
      <h3 className="text-sm font-semibold text-gray-900 mb-4">
        同一 Credential の他の Location
        {locations.length > 0 && (
          <span className="ml-1.5 text-xs text-gray-400 font-normal">({locations.length})</span>
        )}
      </h3>
      {locations.length === 0 ? (
        <p className="text-sm text-gray-500">他の Location はありません。</p>
      ) : (
        <div className="space-y-2">
          {locations.map((loc) => (
            <div
              key={loc.id}
              className="flex items-center justify-between p-3 border rounded-md bg-gray-50"
            >
              <div className="flex items-center gap-3">
                <span className="text-xs text-gray-400">
                  <ServiceIcon serviceName={loc.serviceName} className="w-3.5 h-3.5 inline-block align-text-bottom mr-1" />
                  {loc.serviceName}
                </span>
                <NextLink
                  href={`/inventory/${loc.id}`}
                  className="text-sm text-blue-600 hover:underline"
                >
                  {loc.identifier}
                </NextLink>
                <span className="text-xs text-gray-400 font-mono">{loc.path}</span>
              </div>
              <span className="text-xs text-gray-400">{formatDate(loc.lastSeenAt)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
