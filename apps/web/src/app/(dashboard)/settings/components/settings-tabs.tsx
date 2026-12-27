'use client'

import NextLink from 'next/link'
import { useSelectedLayoutSegment } from 'next/navigation'
import { TabNav, tabClass } from '@/components/ui/tabs'

const TABS = [
  { segment: 'services', label: 'サービス' },
  { segment: 'api-tokens', label: 'API トークン' },
  { segment: 'organization', label: '組織' },
] as const

/** 設定のタブ。各タブは独立したルート（/settings/<segment>） */
export function SettingsTabs() {
  const current = useSelectedLayoutSegment()

  return (
    <TabNav aria-label="設定" className="mb-6">
      {TABS.map(({ segment, label }) => (
        <NextLink
          key={segment}
          href={`/settings/${segment}`}
          aria-current={segment === current ? 'page' : undefined}
          className={tabClass(segment === current)}
        >
          {label}
        </NextLink>
      ))}
    </TabNav>
  )
}
