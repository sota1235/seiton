'use client'

import { Tabs } from '@/components/ui/tabs'

export type InventoryTab = 'locations' | 'credentials'

const TABS = [
  { value: 'locations', label: 'Location' },
  { value: 'credentials', label: 'Credential' },
] as const

export type InventoryTabsProps = {
  activeTab: InventoryTab
  onTabChange: (tab: InventoryTab) => void
}

export function InventoryTabs({ activeTab, onTabChange }: InventoryTabsProps) {
  return <Tabs<InventoryTab> label="一覧の種類" value={activeTab} onChange={onTabChange} tabs={TABS} />
}
