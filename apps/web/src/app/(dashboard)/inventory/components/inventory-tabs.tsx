'use client'

export type InventoryTab = 'locations' | 'substances'

export type InventoryTabsProps = {
  activeTab: InventoryTab
  onTabChange: (tab: InventoryTab) => void
  locationCount?: number
  substanceCount?: number
}

export function InventoryTabs({ activeTab, onTabChange, locationCount, substanceCount }: InventoryTabsProps) {
  return (
    <div className="flex border-b">
      <button
        onClick={() => onTabChange('locations')}
        className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
          activeTab === 'locations'
            ? 'border-gray-900 text-gray-900'
            : 'border-transparent text-gray-500 hover:text-gray-700'
        }`}
      >
        Location
        {locationCount !== undefined && (
          <span className="ml-1.5 text-xs text-gray-400">({locationCount})</span>
        )}
      </button>
      <button
        onClick={() => onTabChange('substances')}
        className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
          activeTab === 'substances'
            ? 'border-gray-900 text-gray-900'
            : 'border-transparent text-gray-500 hover:text-gray-700'
        }`}
      >
        Substance
        {substanceCount !== undefined && (
          <span className="ml-1.5 text-xs text-gray-400">({substanceCount})</span>
        )}
      </button>
    </div>
  )
}
