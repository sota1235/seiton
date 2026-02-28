'use client'

import { Search } from 'lucide-react'
import type { InventoryTab } from './inventory-tabs'

export type LocationFilters = {
  search: string
  integrationType: string
  linkStatus: string
  riskLevel: string
}

export type SubstanceFilters = {
  search: string
  riskLevel: string
}

type InventoryFiltersProps = {
  tab: InventoryTab
  locationFilters: LocationFilters
  substanceFilters: SubstanceFilters
  onLocationFilterChange: (filters: LocationFilters) => void
  onSubstanceFilterChange: (filters: SubstanceFilters) => void
}

export function InventoryFilters({
  tab,
  locationFilters,
  substanceFilters,
  onLocationFilterChange,
  onSubstanceFilterChange,
}: InventoryFiltersProps) {
  if (tab === 'locations') {
    return (
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder="識別子で検索..."
            value={locationFilters.search}
            onChange={(e) =>
              onLocationFilterChange({ ...locationFilters, search: e.target.value })
            }
            className="text-sm border rounded-md pl-8 pr-3 py-1.5 bg-white text-gray-700 w-48"
          />
        </div>
        <select
          value={locationFilters.integrationType}
          onChange={(e) =>
            onLocationFilterChange({ ...locationFilters, integrationType: e.target.value })
          }
          className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
        >
          <option value="">すべてのタイプ</option>
          <option value="github">GitHub</option>
          <option value="aws">AWS</option>
          <option value="gcp">GCP</option>
        </select>
        <select
          value={locationFilters.linkStatus}
          onChange={(e) =>
            onLocationFilterChange({ ...locationFilters, linkStatus: e.target.value })
          }
          className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
        >
          <option value="">すべての状態</option>
          <option value="linked">紐付け済み</option>
          <option value="unlinked">未紐付け</option>
        </select>
        <select
          value={locationFilters.riskLevel}
          onChange={(e) =>
            onLocationFilterChange({ ...locationFilters, riskLevel: e.target.value })
          }
          className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
        >
          <option value="">すべてのリスク</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-3 flex-wrap">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          type="text"
          placeholder="サービス名で検索..."
          value={substanceFilters.search}
          onChange={(e) =>
            onSubstanceFilterChange({ ...substanceFilters, search: e.target.value })
          }
          className="text-sm border rounded-md pl-8 pr-3 py-1.5 bg-white text-gray-700 w-48"
        />
      </div>
      <select
        value={substanceFilters.riskLevel}
        onChange={(e) =>
          onSubstanceFilterChange({ ...substanceFilters, riskLevel: e.target.value })
        }
        className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
      >
        <option value="">すべてのリスク</option>
        <option value="critical">Critical</option>
        <option value="high">High</option>
        <option value="medium">Medium</option>
        <option value="low">Low</option>
      </select>
    </div>
  )
}
