'use client'

import NextLink from 'next/link'
import { ServiceIcon } from '@/components/icons'
import { LinkStatusBadge } from './link-status-badge'
import { formatDate } from '@/lib/utils'

export type LocationItem = {
  id: string
  identifier: string
  service: { id: string; name: string }
  type: { id: string; name: string }
  path: string
  integrationName: string | null
  isLinked: boolean
  credentialName: string | null
  /** アーカイブ済みの場合の時刻（null = 稼働中） */
  archivedAt?: string | null
  lastSeenAt: string
  firstDetectedAt: string
}

export type LocationTableProps = {
  items: LocationItem[]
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
            <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">サービス</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">タイプ</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">パス</th>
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
                {item.archivedAt && (
                  <span className="ml-1.5 text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">
                    アーカイブ
                  </span>
                )}
              </td>
              <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                <span className="inline-flex items-center gap-1.5">
                  <ServiceIcon serviceName={item.service.name} />
                  {item.service.name}
                  {item.integrationName && (
                    <span className="text-xs text-gray-400">({item.integrationName})</span>
                  )}
                </span>
              </td>
              <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{item.type.name}</td>
              <td className="px-4 py-3 text-gray-600 font-mono text-xs max-w-xs truncate">
                {item.path}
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
