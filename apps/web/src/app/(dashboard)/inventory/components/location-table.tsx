'use client'

import NextLink from 'next/link'
import { SeverityBadge } from './severity-badge'
import { LinkStatusBadge } from './link-status-badge'
import type { SeverityLevel } from './severity-badge'

export type LocationItem = {
  id: string
  identifier: string
  integrationType: string
  locationType: string
  path: string
  integrationName: string | null
  isLinked: boolean
  substanceName: string | null
  highestRiskSeverity: string | null
  riskCount: number
  lastSeenAt: string
  firstDetectedAt: string
}

export type LocationTableProps = {
  items: LocationItem[]
}

const INTEGRATION_LABELS: Record<string, string> = {
  github: 'GitHub',
  aws: 'AWS',
  gcp: 'GCP',
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function LocationTable({ items }: LocationTableProps) {
  if (items.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <p>Location が見つかりませんでした。</p>
      </div>
    )
  }

  return (
    <div className="border rounded-lg overflow-x-auto">
      <table className="min-w-[800px] w-full text-sm">
        <thead className="bg-gray-50 border-b">
          <tr>
            <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap w-28">紐付け</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">識別子</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">インテグレーション</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">パス</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap w-24">リスク</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap w-28">最終スキャン</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item) => (
            <tr key={item.id} className="hover:bg-gray-50 transition-colors">
              <td className="px-4 py-3 whitespace-nowrap">
                <LinkStatusBadge isLinked={item.isLinked} />
              </td>
              <td className="px-4 py-3">
                <NextLink
                  href={`/inventory/${item.id}`}
                  className="text-blue-600 hover:underline font-medium"
                >
                  {item.identifier}
                </NextLink>
              </td>
              <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                <span className="inline-flex items-center gap-1.5">
                  {INTEGRATION_LABELS[item.integrationType] ?? item.integrationType}
                  {item.integrationName && (
                    <span className="text-xs text-gray-400">({item.integrationName})</span>
                  )}
                </span>
              </td>
              <td className="px-4 py-3 text-gray-600 font-mono text-xs max-w-xs truncate">
                {item.path}
              </td>
              <td className="px-4 py-3 whitespace-nowrap">
                <SeverityBadge severity={item.highestRiskSeverity as SeverityLevel | null} />
                {item.riskCount > 0 && (
                  <span className="ml-1 text-xs text-gray-400">({item.riskCount})</span>
                )}
              </td>
              <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">
                {formatDate(item.lastSeenAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
