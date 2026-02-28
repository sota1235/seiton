'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2 } from 'lucide-react'
import { InventoryTabs } from './components/inventory-tabs'
import { InventoryFilters } from './components/inventory-filters'
import { LocationTable } from './components/location-table'
import { SubstanceTable } from './components/substance-table'
import type { InventoryTab } from './components/inventory-tabs'
import type { LocationFilters, SubstanceFilters } from './components/inventory-filters'
import type { LocationItem } from './components/location-table'
import type { SubstanceItem } from './components/substance-table'

export default function InventoryPage() {
  const [activeTab, setActiveTab] = useState<InventoryTab>('locations')
  const [loading, setLoading] = useState(true)
  const [locationItems, setLocationItems] = useState<LocationItem[]>([])
  const [substanceItems, setSubstanceItems] = useState<SubstanceItem[]>([])
  const [locationFilters, setLocationFilters] = useState<LocationFilters>({
    search: '',
    integrationType: '',
    linkStatus: '',
    riskLevel: '',
  })
  const [substanceFilters, setSubstanceFilters] = useState<SubstanceFilters>({
    search: '',
    riskLevel: '',
  })

  const fetchLocations = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (locationFilters.search) params.set('search', locationFilters.search)
      if (locationFilters.integrationType) params.set('integrationType', locationFilters.integrationType)
      if (locationFilters.linkStatus) params.set('linkStatus', locationFilters.linkStatus)
      if (locationFilters.riskLevel) params.set('riskLevel', locationFilters.riskLevel)

      const res = await fetch(`/api/inventory/locations?${params}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setLocationItems(data.items)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [locationFilters])

  const fetchSubstances = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (substanceFilters.search) params.set('search', substanceFilters.search)
      if (substanceFilters.riskLevel) params.set('riskLevel', substanceFilters.riskLevel)

      const res = await fetch(`/api/inventory/substances?${params}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setSubstanceItems(data.items)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [substanceFilters])

  useEffect(() => {
    if (activeTab === 'locations') {
      fetchLocations()
    } else {
      fetchSubstances()
    }
  }, [activeTab, fetchLocations, fetchSubstances])

  return (
    <div className="p-8 max-w-6xl">
      <div className="mb-6">
        <h2 className="text-2xl font-bold">Inventory</h2>
        <p className="text-sm text-muted-foreground mt-1">
          スキャンで検出された NHI の一覧
        </p>
      </div>

      <InventoryTabs
        activeTab={activeTab}
        onTabChange={setActiveTab}
        locationCount={locationItems.length}
        substanceCount={substanceItems.length}
      />

      <div className="mt-4 mb-4">
        <InventoryFilters
          tab={activeTab}
          locationFilters={locationFilters}
          substanceFilters={substanceFilters}
          onLocationFilterChange={setLocationFilters}
          onSubstanceFilterChange={setSubstanceFilters}
        />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" />
          <span>読み込み中...</span>
        </div>
      ) : activeTab === 'locations' ? (
        <LocationTable items={locationItems} />
      ) : (
        <SubstanceTable items={substanceItems} />
      )}
    </div>
  )
}
