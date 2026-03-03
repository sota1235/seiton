'use client'

import { useEffect, useState, useCallback } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Loader2, Plus } from 'lucide-react'
import { InventoryTabs } from './components/inventory-tabs'
import { InventoryFilters } from './components/inventory-filters'
import { LocationTable } from './components/location-table'
import { SubstanceTable } from './components/substance-table'
import { CreateSubstanceDialog } from './components/create-substance-dialog'
import { CreateLocationDialog } from './components/create-location-dialog'
import type { InventoryTab } from './components/inventory-tabs'
import type { LocationFilters, SubstanceFilters } from './components/inventory-filters'
import type { LocationItem } from './components/location-table'
import type { SubstanceItem } from './components/substance-table'

const validTabs: InventoryTab[] = ['locations', 'substances']

function parseTab(value: string | null): InventoryTab {
  if (value && validTabs.includes(value as InventoryTab)) {
    return value as InventoryTab
  }
  return 'locations'
}

export default function InventoryPage() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [activeTab, setActiveTab] = useState<InventoryTab>(() => parseTab(searchParams.get('tab')))
  const [loading, setLoading] = useState(true)
  const [locationItems, setLocationItems] = useState<LocationItem[]>([])
  const [substanceItems, setSubstanceItems] = useState<SubstanceItem[]>([])
  const [locationFilters, setLocationFilters] = useState<LocationFilters>({
    search: '',
    integrationType: '',
    linkStatus: '',
  })
  const [substanceFilters, setSubstanceFilters] = useState<SubstanceFilters>({
    search: '',
  })
  const handleTabChange = useCallback((tab: InventoryTab) => {
    setActiveTab(tab)
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', tab)
    router.replace(`?${params.toString()}`)
  }, [searchParams, router])

  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [createLocationDialogOpen, setCreateLocationDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const fetchLocations = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (locationFilters.search) params.set('search', locationFilters.search)
      if (locationFilters.integrationType) params.set('integrationType', locationFilters.integrationType)
      if (locationFilters.linkStatus) params.set('linkStatus', locationFilters.linkStatus)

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

  async function handleCreateSubstance(data: {
    serviceName: string
    keyType: string
    purpose: string
    permissions: string
    ownerTeamId: string
    ownerTeamName: string
    sensitivityLevel: string
    rotationPeriodDays: string
    identifierHint: string
  }) {
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/inventory/substances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceName: data.serviceName,
          keyType: data.keyType,
          purpose: data.purpose || undefined,
          permissions: data.permissions || undefined,
          ownerTeamName: data.ownerTeamName || undefined,
          sensitivityLevel: data.sensitivityLevel || undefined,
          rotationPeriodDays: data.rotationPeriodDays ? Number(data.rotationPeriodDays) : undefined,
          identifierHint: data.identifierHint || undefined,
        }),
      })
      if (!res.ok) throw new Error('Failed to create substance')
      setCreateDialogOpen(false)
      fetchSubstances()
    } catch (err) {
      console.error(err)
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleCreateLocation(data: {
    identifier: string
    integrationType: string
    note: string
  }) {
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/inventory/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: data.identifier,
          integrationType: data.integrationType,
          note: data.note || undefined,
        }),
      })
      if (!res.ok) throw new Error('Failed to create location')
      setCreateLocationDialogOpen(false)
      fetchLocations()
    } catch (err) {
      console.error(err)
    } finally {
      setIsSubmitting(false)
    }
  }

  useEffect(() => {
    if (activeTab === 'locations') {
      fetchLocations()
    } else {
      fetchSubstances()
    }
  }, [activeTab, fetchLocations, fetchSubstances])

  return (
    <div className="p-8 max-w-6xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold">Inventory</h2>
          <p className="text-sm text-muted-foreground mt-1">
            スキャンで検出された NHI の一覧
          </p>
        </div>
        {activeTab === 'locations' && (
          <button
            onClick={() => setCreateLocationDialogOpen(true)}
            className="flex items-center gap-1.5 text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Location を追加
          </button>
        )}
        {activeTab === 'substances' && (
          <button
            onClick={() => setCreateDialogOpen(true)}
            className="flex items-center gap-1.5 text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Substance を追加
          </button>
        )}
      </div>

      <InventoryTabs
        activeTab={activeTab}
        onTabChange={handleTabChange}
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

      <CreateSubstanceDialog
        open={createDialogOpen}
        onClose={() => setCreateDialogOpen(false)}
        onSubmit={handleCreateSubstance}
        isSubmitting={isSubmitting}
      />

      <CreateLocationDialog
        open={createLocationDialogOpen}
        onClose={() => setCreateLocationDialogOpen(false)}
        onSubmit={handleCreateLocation}
        isSubmitting={isSubmitting}
      />
    </div>
  )
}
