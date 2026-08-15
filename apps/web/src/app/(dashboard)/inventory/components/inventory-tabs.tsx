'use client'

export type InventoryTab = 'locations' | 'credentials'

export type InventoryTabsProps = {
  activeTab: InventoryTab
  onTabChange: (tab: InventoryTab) => void
}

export function InventoryTabs({ activeTab, onTabChange }: InventoryTabsProps) {
  return (
    <div className="flex border-b overflow-x-auto">
      <button
        onClick={() => onTabChange('locations')}
        className={`shrink-0 whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
          activeTab === 'locations'
            ? 'border-gray-900 text-gray-900'
            : 'border-transparent text-gray-500 hover:text-gray-700'
        }`}
      >
        Location
      </button>
      <button
        onClick={() => onTabChange('credentials')}
        className={`shrink-0 whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
          activeTab === 'credentials'
            ? 'border-gray-900 text-gray-900'
            : 'border-transparent text-gray-500 hover:text-gray-700'
        }`}
      >
        Credential
      </button>
    </div>
  )
}
