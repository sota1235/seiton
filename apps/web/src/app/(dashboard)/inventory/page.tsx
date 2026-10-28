'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Loader2, Plus } from 'lucide-react'
import { toManualPermissions } from '@seiton/shared'
import { useLocationOptions } from '@/hooks/use-service-options'
import { apiErrorMessage, type SubmitResult } from '@/lib/api-error'
import { InventoryTabs } from './components/inventory-tabs'
import { InventoryFilters } from './components/inventory-filters'
import { LocationTable } from './components/location-table'
import { CredentialTable } from './components/credential-table'
import { CreateCredentialDialog } from './components/create-credential-dialog'
import { CreateLocationDialog } from './components/create-location-dialog'
import type { CreateCredentialFormData } from './components/create-credential-dialog'
import type { CreateLocationFormData } from './components/create-location-dialog'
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
    status: '',
  })
  const [credentialFilters, setCredentialFilters] = useState<CredentialFilters>({
    search: '',
    serviceId: '',
    status: '',
  })
  const [services, setServices] = useState<{ id: string; name: string }[]>([])
  const { services: locationServices } = useLocationOptions(true)
  const handleTabChange = useCallback((tab: InventoryTab) => {
    setActiveTab(tab)
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', tab)
    router.replace(`?${params.toString()}`)
  }, [searchParams, router])

  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [createLocationDialogOpen, setCreateLocationDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // 検索欄の入力・フィルタ変更ごとに取得するため、後から出したリクエストの結果だけを反映する
  // （応答が前後すると古い検索条件の結果で一覧が上書きされる）
  const locationsRequestSeq = useRef(0)
  const fetchLocations = useCallback(async () => {
    const seq = ++locationsRequestSeq.current
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (locationFilters.search) params.set('search', locationFilters.search)
      if (locationFilters.serviceId) params.set('serviceId', locationFilters.serviceId)
      if (locationFilters.linkStatus) params.set('linkStatus', locationFilters.linkStatus)
      if (locationFilters.status) params.set('status', locationFilters.status)

      const res = await fetch(`/api/inventory/locations?${params}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (seq !== locationsRequestSeq.current) return
      setLocationItems(data.items)
    } catch (err) {
      console.error(err)
    } finally {
      if (seq === locationsRequestSeq.current) setLoading(false)
    }
  }, [locationFilters])

  const credentialsRequestSeq = useRef(0)
  const fetchCredentials = useCallback(async () => {
    const seq = ++credentialsRequestSeq.current
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (credentialFilters.search) params.set('search', credentialFilters.search)
      if (credentialFilters.serviceId) params.set('serviceId', credentialFilters.serviceId)
      if (credentialFilters.status) params.set('status', credentialFilters.status)

      const res = await fetch(`/api/inventory/credentials?${params}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (seq !== credentialsRequestSeq.current) return
      setCredentialItems(data.items)
    } catch (err) {
      console.error(err)
    } finally {
      if (seq === credentialsRequestSeq.current) setLoading(false)
    }
  }, [credentialFilters])

  async function handleCreateCredential(data: CreateCredentialFormData): Promise<SubmitResult> {
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/inventory/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: data.serviceId,
          keyTypeId: data.keyTypeId,
          name: data.name.trim() || undefined,
          purpose: data.purpose || undefined,
          permissions: toManualPermissions(data.permissions),
          ownerTeamId: data.ownerTeamId || undefined,
          sensitivityLevel: data.sensitivityLevel || undefined,
          rotationPeriodDays: data.rotationPeriodDays ? Number(data.rotationPeriodDays) : undefined,
          identifierHint: data.identifierHint || undefined,
          // 未確定（ユーザー一覧の取得前・取得失敗）のときは送らず、作成者を管理者にする
          adminUserIds: data.adminUserIds,
        }),
      })
      if (!res.ok) {
        return { ok: false, error: await apiErrorMessage(res, '追加に失敗しました。') }
      }
      setCreateDialogOpen(false)
      fetchCredentials()
      return { ok: true }
    } catch (err) {
      console.error(err)
      return { ok: false, error: '追加に失敗しました。通信環境を確認して再度お試しください。' }
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleCreateLocation(data: CreateLocationFormData): Promise<SubmitResult> {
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
          // 未確定（ユーザー一覧の取得前・取得失敗）のときは送らず、作成者を管理者にする
          adminUserIds: data.adminUserIds,
        }),
      })
      if (!res.ok) {
        return { ok: false, error: await apiErrorMessage(res, '追加に失敗しました。') }
      }
      setCreateLocationDialogOpen(false)
      fetchLocations()
      return { ok: true }
    } catch (err) {
      console.error(err)
      return { ok: false, error: '追加に失敗しました。通信環境を確認して再度お試しください。' }
    } finally {
      setIsSubmitting(false)
    }
  }

  useEffect(() => {
    fetch('/api/settings/services')
      .then((res) => res.json())
      .then((data) => setServices(data.services.map((s: { id: string; name: string }) => ({ id: s.id, name: s.name }))))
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
    <div className="p-4 sm:p-8 max-w-6xl">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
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
