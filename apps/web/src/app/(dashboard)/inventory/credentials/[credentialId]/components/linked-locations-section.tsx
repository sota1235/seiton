'use client'

import NextLink from 'next/link'
import { Plus, X } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { ServiceIcon } from '@/components/icons'
import { ManagedBadge } from '@/components/managed-badge'

export type LinkedLocation = {
  id: string
  identifier: string
  serviceName: string
  path: string
  lastSeenAt: string
  /** seiton の管理 Location（インテグレーション接続中はリンク解除不可） */
  isManaged?: boolean
  /** アーカイブ済みの Location（リンクは保持されるが、設置先としては現役でない） */
  archivedAt?: string | null
}

export type LinkedLocationsSectionProps = {
  locations: LinkedLocation[]
  onAddLocation?: () => void
  onUnlink?: (locationId: string) => void
}

export function LinkedLocationsSection({ locations, onAddLocation, onUnlink }: LinkedLocationsSectionProps) {
  return (
    <section className="border rounded-lg p-5 bg-white" data-testid="linked-locations-section">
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
              className="flex flex-col gap-2 p-3 border rounded-md bg-gray-50 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
            >
              {/* flex-wrap で各要素を折り返す。nowrap だと識別子だけが縮小可能な要素になり、
                  break-all と相まって 1 文字ずつ折り返してしまう */}
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
                {/* 親が items-baseline のため inline-flex にせず、テキストのベースラインを保つ */}
                <span className="text-xs text-gray-400 shrink-0">
                  <ServiceIcon serviceName={loc.serviceName} className="w-3.5 h-3.5 inline-block align-text-bottom mr-1" />
                  {loc.serviceName}
                </span>
                <NextLink
                  href={`/inventory/${loc.id}`}
                  className="text-sm text-blue-600 hover:underline break-all min-w-0"
                >
                  {loc.identifier}
                </NextLink>
                <span className="text-xs text-gray-400 font-mono truncate min-w-0 max-w-full sm:max-w-xs">{loc.path}</span>
                {loc.isManaged && <ManagedBadge />}
                {loc.archivedAt && (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 shrink-0 whitespace-nowrap">
                    アーカイブ
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 shrink-0 sm:justify-start">
                <span className="text-xs text-gray-400 whitespace-nowrap">{formatDate(loc.lastSeenAt)}</span>
                {onUnlink && (
                  <button
                    onClick={() => onUnlink(loc.id)}
                    disabled={loc.isManaged}
                    className="text-gray-400 hover:text-red-500 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-gray-400"
                    title={
                      loc.isManaged
                        ? 'インテグレーション接続中は解除できません。切断は インテグレーション管理 から行えます'
                        : '紐付けを解除'
                    }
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
