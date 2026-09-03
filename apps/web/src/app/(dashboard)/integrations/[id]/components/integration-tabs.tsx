'use client'

import NextLink from 'next/link'
import { useSelectedLayoutSegment } from 'next/navigation'

/**
 * 詳細ページのタブ。各タブは独立したルート（概要 = /integrations/[id]、
 * スキャン履歴 = /integrations/[id]/scan-logs）で、layout がヘッダーと一緒に描画する。
 * アクティブ判定は URL 文字列ではなく layout 直下のセグメントで行う
 * （概要 = セグメントなし、スキャン履歴 = 'scan-logs'）
 */
export function IntegrationTabs({
  integrationId,
  canViewScanLogs,
}: {
  integrationId: string
  canViewScanLogs: boolean
}) {
  const segment = useSelectedLayoutSegment()
  const base = `/integrations/${integrationId}`
  const tabs = [
    { href: base, label: '概要', active: segment === null },
    ...(canViewScanLogs
      ? [{ href: `${base}/scan-logs`, label: 'スキャン履歴', active: segment === 'scan-logs' }]
      : []),
  ]

  return (
    <nav aria-label="インテグレーションの詳細" className="flex gap-6 border-b text-sm">
      {tabs.map((tab) => (
        <NextLink
          key={tab.href}
          href={tab.href}
          aria-current={tab.active ? 'page' : undefined}
          className={`-mb-px py-2 border-b-2 transition-colors ${
            tab.active
              ? 'border-gray-900 text-gray-900 font-medium'
              : 'border-transparent text-muted-foreground hover:text-gray-900'
          }`}
        >
          {tab.label}
        </NextLink>
      ))}
    </nav>
  )
}
