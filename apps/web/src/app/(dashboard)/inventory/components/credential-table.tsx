'use client'

import NextLink from 'next/link'
import { deriveCredentialDisplayStatus } from '@seiton/shared'
import { formatDate } from '@/lib/utils'
import { ServiceIcon } from '@/components/icons'
import { LinkStatusBadge } from './link-status-badge'

export type CredentialItem = {
  id: string
  service: { id: string; name: string; iconUrl?: string | null }
  keyType: { id: string; name: string }
  /** 一覧で見分けるための任意の表示名。未設定なら null */
  name?: string | null
  purpose: string | null
  ownerTeamName: string | null
  ownerTeamId: string | null
  sensitivityLevel: string
  lastRotatedAt: string | null
  rotationPeriodDays: number | null
  status: string
  issuerStatus?: string | null
  issuerMissingSince?: string | null
  plannedAction?: string | null
  locationCount: number
  createdAt: string
}

/** 通常の稼働中以外（アーカイブ・失効・消失・廃止予定）のときだけ表示ステータスのバッジを出す */
function DisplayStatusBadge({ item }: { item: CredentialItem }) {
  const display = deriveCredentialDisplayStatus({
    status: item.status,
    issuerStatus: item.issuerStatus ?? null,
    issuerMissingSince: item.issuerMissingSince ?? null,
    plannedAction: item.plannedAction ?? null,
  })
  if (display.key === 'active') return null
  return (
    <span className="text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 shrink-0 whitespace-nowrap">
      {display.label}
    </span>
  )
}

export type CredentialTableProps = {
  items: CredentialItem[]
}

export function CredentialTable({ items }: CredentialTableProps) {
  if (items.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <p>Credential が見つかりませんでした。</p>
      </div>
    )
  }

  return (
    <div className="border rounded-lg overflow-x-auto">
      <table className="min-w-[900px] w-full text-sm">
        <thead className="bg-gray-50 border-b">
          <tr>
            <th className="text-left px-4 py-3 font-medium text-gray-600">ステータス</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">名前</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">サービス名</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">種別</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">設置場所</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">オーナー</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">最終ローテーション</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item) => (
            <tr key={item.id} className="hover:bg-gray-50 transition-colors">
              <td className="px-4 py-3">
                <LinkStatusBadge isLinked={item.locationCount > 0} />
              </td>
              <td className="px-4 py-3 font-medium">
                {/* リンクとバッジで縦位置が揃うよう flex で中央揃えにする */}
                <span className="flex items-center gap-1.5">
                  <NextLink
                    href={`/inventory/credentials/${item.id}`}
                    className="text-blue-600 hover:underline break-all"
                  >
                    {item.name ?? <span className="text-gray-400 font-normal">名前未設定</span>}
                  </NextLink>
                  <DisplayStatusBadge item={item} />
                </span>
              </td>
              <td className="px-4 py-3 text-gray-600">
                <span className="inline-flex items-center gap-1.5">
                  <ServiceIcon serviceName={item.service.name} />
                  {item.service.name}
                </span>
              </td>
              <td className="px-4 py-3 text-gray-600">
                {item.keyType.name}
              </td>
              <td className="px-4 py-3 text-gray-600">
                {item.locationCount}
                <span className="text-xs text-gray-400 ml-0.5">箇所</span>
              </td>
              <td className="px-4 py-3 text-gray-600">
                {item.ownerTeamName ?? <span className="text-gray-400">—</span>}
              </td>
              <td className="px-4 py-3 text-gray-500 text-xs">
                {item.lastRotatedAt ? formatDate(item.lastRotatedAt) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
