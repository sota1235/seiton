'use client'

import { useEffect, useState, useCallback } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Loader2, Plus } from 'lucide-react'
import { toManualPermissions } from '@seiton/shared'
import { InventoryTabs } from './components/inventory-tabs'
import { InventoryFilters } from './components/inventory-filters'
import { LocationTable } from './components/location-table'
import { CredentialTable } from './components/credential-table'
import { CreateCredentialDialog } from './components/create-credential-dialog'
import { CreateLocationDialog } from './components/create-location-dialog'
import type { InventoryTab } from './components/inventory-tabs'
import type { LocationFilters, CredentialFilters } from './components/inventory-filters'
import type { LocationItem } from './components/location-table'
import type { CredentialItem } from './components/credential-table'

const validTabs: InventoryTab[] = ['locations', 'credentials']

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
  const [credentialItems, setCredentialItems] = useState<CredentialItem[]>([])
  const [locationFilters, setLocationFilters] = useState<LocationFilters>({
    search: '',
    serviceId: '',
    linkStatus: '',
  })
  const [credentialFilters, setCredentialFilters] = useState<CredentialFilters>({
    search: '',
    serviceId: '',
  })
  const [services, setServices] = useState<{ id: string; name: string }[]>([])
  const [locationServices, setLocationServices] = useState<{ id: string; name: string }[]>([])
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
      if (locationFilters.serviceId) params.set('serviceId', locationFilters.serviceId)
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

  const fetchCredentials = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (credentialFilters.search) params.set('search', credentialFilters.search)
      if (credentialFilters.serviceId) params.set('serviceId', credentialFilters.serviceId)

      const res = await fetch(`/api/inventory/credentials?${params}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setCredentialItems(data.items)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [credentialFilters])

  async function handleCreateCredential(data: {
    serviceId: string
    keyTypeId: string
    purpose: string
    permissions: string
    ownerTeamId: string
    sensitivityLevel: string
    rotationPeriodDays: string
    identifierHint: string
  }) {
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/inventory/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: data.serviceId,
          keyTypeId: data.keyTypeId,
          purpose: data.purpose || undefined,
          permissions: toManualPermissions(data.permissions),
          ownerTeamId: data.ownerTeamId || undefined,
          sensitivityLevel: data.sensitivityLevel || undefined,
          rotationPeriodDays: data.rotationPeriodDays ? Number(data.rotationPeriodDays) : undefined,
          identifierHint: data.identifierHint || undefined,
        }),
      })
      if (!res.ok) throw new Error('Failed to create credential')
      setCreateDialogOpen(false)
      fetchCredentials()
    } catch (err) {
      console.error(err)
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleCreateLocation(data: {
    identifier: string
    serviceId: string
    typeId: string
    note: string
  }): Promise<boolean> {
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/inventory/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: data.identifier,
          serviceId: data.serviceId,
          typeId: data.typeId,
          note: data.note || undefined,
        }),
      })
      if (!res.ok) return false
      setCreateLocationDialogOpen(false)
      fetchLocations()
      return true
    } catch (err) {
      console.error(err)
      return false
    } finally {
      setIsSubmitting(false)
    }
  }

  useEffect(() => {
    fetch('/api/settings/services')
      .then((res) => res.json())
      .then((data) => setServices(data.services.map((s: { id: string; name: string }) => ({ id: s.id, name: s.name }))))
      .catch(console.error)
    fetch('/api/location-options')
      .then((res) => res.json())
      .then((data) => setLocationServices(data.services.map((s: { id: string; name: string }) => ({ id: s.id, name: s.name }))))
      .catch(console.error)
  }, [])

  useEffect(() => {
    if (activeTab === 'locations') {
      fetchLocations()
    } else {
      fetchCredentials()
    }
  }, [activeTab, fetchLocations, fetchCredentials])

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
        {activeTab === 'credentials' && (
          <button
            onClick={() => setCreateDialogOpen(true)}
            className="flex items-center gap-1.5 text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Credential を追加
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
          credentialFilters={credentialFilters}
          onLocationFilterChange={setLocationFilters}
          onCredentialFilterChange={setCredentialFilters}
          services={services}
          locationServices={locationServices}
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
        <CredentialTable items={credentialItems} />
      )}

      <CreateCredentialDialog
        open={createDialogOpen}
        onClose={() => setCreateDialogOpen(false)}
        onSubmit={handleCreateCredential}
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
