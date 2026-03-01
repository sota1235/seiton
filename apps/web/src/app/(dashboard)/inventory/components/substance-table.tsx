'use client'

import NextLink from 'next/link'
import { SeverityBadge } from './severity-badge'
import type { SeverityLevel } from './severity-badge'

export type SubstanceItem = {
  id: string
  serviceName: string
  keyType: string
  purpose: string | null
  ownerTeamName: string | null
  ownerTeamId: string | null
  sensitivityLevel: string
  lastRotatedAt: string | null
  rotationPeriodDays: number | null
  status: string
  locationCount: number
  highestRiskSeverity: string | null
  riskCount: number
  createdAt: string
}

export type SubstanceTableProps = {
  items: SubstanceItem[]
}

const KEY_TYPE_LABELS: Record<string, string> = {
  pat: 'PAT',
  access_key: 'アクセスキー',
  service_account: 'サービスアカウント',
  api_key: 'APIキー',
  deploy_key: 'デプロイキー',
  oauth_token: 'OAuthトークン',
  ssh_key: 'SSHキー',
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function SubstanceTable({ items }: SubstanceTableProps) {
  if (items.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <p>Substance が見つかりませんでした。</p>
      </div>
    )
  }

  return (
    <div className="border rounded-lg overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 border-b">
          <tr>
            <th className="text-left px-4 py-3 font-medium text-gray-600">サービス名</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">種別</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">設置場所</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">オーナー</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">最終ローテーション</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">リスク</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item) => (
            <tr key={item.id} className="hover:bg-gray-50 transition-colors">
              <td className="px-4 py-3 font-medium">
                <NextLink
                  href={`/inventory/substances/${item.id}`}
                  className="text-blue-600 hover:underline"
                >
                  {item.serviceName}
                </NextLink>
              </td>
              <td className="px-4 py-3 text-gray-600">
                {KEY_TYPE_LABELS[item.keyType] ?? item.keyType}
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
              <td className="px-4 py-3">
                <SeverityBadge severity={item.highestRiskSeverity as SeverityLevel | null} />
                {item.riskCount > 0 && (
                  <span className="ml-1 text-xs text-gray-400">({item.riskCount})</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
