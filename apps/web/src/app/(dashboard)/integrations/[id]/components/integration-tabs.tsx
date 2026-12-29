'use client'

import NextLink from 'next/link'
import { useSelectedLayoutSegment } from 'next/navigation'
import { TabNav, tabClass } from '@/components/ui/tabs'

/**
 * 詳細ページのタブ。各タブは独立したルート（概要 = /integrations/[id]、
 * スキャン履歴 = /integrations/[id]/scan-logs、変更履歴 = /integrations/[id]/history）で、layout がヘッダーと一緒に描画する。
 * アクティブ判定は URL 文字列ではなく layout 直下のセグメントで行う
 * （概要 = セグメントなし、スキャン履歴 = 'scan-logs'）
 */
export function IntegrationTabs({
  integrationId,
  canViewScanLogs,
  canViewHistory,
}: {
  integrationId: string
  canViewScanLogs: boolean
  canViewHistory: boolean
}) {
  const segment = useSelectedLayoutSegment()
  const base = `/integrations/${integrationId}`
  const tabs = [
    { href: base, label: '概要', active: segment === null },
    ...(canViewScanLogs
      ? [{ href: `${base}/scan-logs`, label: 'スキャン履歴', active: segment === 'scan-logs' }]
      : []),
    ...(canViewHistory
      ? [{ href: `${base}/history`, label: '変更履歴', active: segment === 'history' }]
      : []),
  ]

  return (
    <TabNav aria-label="インテグレーションの詳細">
      {tabs.map((tab) => (
        <NextLink
          key={tab.href}
          href={tab.href}
          aria-current={tab.active ? 'page' : undefined}
          className={tabClass(tab.active)}
        >
          {tab.label}
        </NextLink>
      ))}
    </TabNav>
  )
}
