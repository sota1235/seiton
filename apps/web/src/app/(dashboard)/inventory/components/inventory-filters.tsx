'use client'

import { Search } from 'lucide-react'
import type { InventoryTab } from './inventory-tabs'

export type LocationFilters = {
  search: string
  integrationType: string
  linkStatus: string
}

export type CredentialFilters = {
  search: string
  serviceId: string
}

type InventoryFiltersProps = {
  tab: InventoryTab
  locationFilters: LocationFilters
  credentialFilters: CredentialFilters
  onLocationFilterChange: (filters: LocationFilters) => void
  onCredentialFilterChange: (filters: CredentialFilters) => void
  services: { id: string; name: string }[]
}

export function InventoryFilters({
  tab,
  locationFilters,
  credentialFilters,
  onLocationFilterChange,
  onCredentialFilterChange,
  services,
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
          value={credentialFilters.search}
          onChange={(e) =>
            onCredentialFilterChange({ ...credentialFilters, search: e.target.value })
          }
          className="text-sm border rounded-md pl-8 pr-3 py-1.5 bg-white text-gray-700 w-48"
        />
      </div>
      <select
        value={credentialFilters.serviceId}
        onChange={(e) =>
          onCredentialFilterChange({ ...credentialFilters, serviceId: e.target.value })
        }
        className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
      >
        <option value="">すべてのサービス</option>
        {services.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </div>
  )
}
