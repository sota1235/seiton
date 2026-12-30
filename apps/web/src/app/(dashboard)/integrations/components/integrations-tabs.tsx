'use client'

import NextLink from 'next/link'
import { TabNav, tabClass } from '@/components/ui/tabs'
import { EXTENSION_PATH, ISSUE_INTEGRATIONS_PATH, SCAN_INTEGRATIONS_PATH } from '../integrations-path'

const TABS = [
  { value: 'scan', href: SCAN_INTEGRATIONS_PATH, label: 'スキャン対象' },
  { value: 'issues', href: ISSUE_INTEGRATIONS_PATH, label: 'Issue 連携' },
  { value: 'extension', href: EXTENSION_PATH, label: 'Chrome 拡張' },
] as const

export type IntegrationsTab = (typeof TABS)[number]['value']

/** 接続の一覧のタブ。詳細（/integrations/[id]）には出さないため、layout ではなく各ページに置く */
export function IntegrationsTabs({ current }: { current: IntegrationsTab }) {
  return (
    <TabNav aria-label="インテグレーションの用途" className="mb-6">
      {TABS.map(({ value, href, label }) => (
        <NextLink
          key={value}
          href={href}
          aria-current={value === current ? 'page' : undefined}
          className={tabClass(value === current)}
        >
          {label}
        </NextLink>
      ))}
    </TabNav>
  )
}
