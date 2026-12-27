'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { Plus } from 'lucide-react'
import { toManualPermissions } from '@seiton/shared'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { useCredentialServiceOptions, useLocationOptions } from '@/hooks/use-service-options'
import { apiErrorMessage, type SubmitResult } from '@/lib/api-error'
import { InventoryTabs } from './components/inventory-tabs'
import { InventoryFilters } from './components/inventory-filters'
import { LocationTable } from './components/location-table'
import { CredentialTable } from './components/credential-table'
import { CreateCredentialDialog } from './components/create-credential-dialog'
import { CreateLocationDialog } from './components/create-location-dialog'
import { parseInventoryView, rememberInventoryQuery, toInventoryQuery, type InventoryView } from './inventory-view'
import type { CreateCredentialFormData } from './components/create-credential-dialog'
import type { CreateLocationFormData } from './components/create-location-dialog'
import type { LocationItem } from './components/location-table'
import type { CredentialItem } from './components/credential-table'

export default function InventoryPage() {
  const searchParams = useSearchParams()
  const [view, setView] = useState<InventoryView>(() => parseInventoryView(searchParams))
  const { tab: activeTab, locationFilters, credentialFilters } = view
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [locationItems, setLocationItems] = useState<LocationItem[]>([])
  const [credentialItems, setCredentialItems] = useState<CredentialItem[]>([])
  const { services: locationServices } = useLocationOptions(activeTab === 'locations')
  const { services: credentialServices } = useCredentialServiceOptions(activeTab === 'credentials')

  // 詳細画面へ移動して戻ったときに同じ表示へ戻れるよう、表示状態を URL に残す。
  // 入力中の値（特に日本語の変換中）が URL の反映待ちで遅れないよう、画面の状態は state を正とする。
  // router.replace は 1 文字ごとにサーバーへ問い合わせるため、履歴の書き換えだけを行う
  const updateView = useCallback((patch: Partial<InventoryView>) => {
    const next = { ...view, ...patch }
    setView(next)
    window.history.replaceState(null, '', `?${toInventoryQuery(next)}`)
  }, [view])

  // サイドバーの Inventory など、この画面の外から URL が変わったときは URL に合わせる。
  // searchParams は自分の書き換えより遅れて届くことがあるため、実際の URL と比べる
  useEffect(() => {
    const current = parseInventoryView(new URLSearchParams(window.location.search))
    setView((prev) => (toInventoryQuery(prev) === toInventoryQuery(current) ? prev : current))
  }, [searchParams])

  useEffect(() => {
    rememberInventoryQuery(toInventoryQuery(view))
  }, [view])

  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [createLocationDialogOpen, setCreateLocationDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // 検索欄の入力・フィルタ変更ごとに取得するため、後から出したリクエストの結果だけを反映する
  // （応答が前後すると古い検索条件の結果で一覧が上書きされる）
  // タブをまたいでも読み込み状態は 1 つなので、連番もタブで共有する
  const requestSeq = useRef(0)
  const fetchLocations = useCallback(async () => {
    const seq = ++requestSeq.current
    setLoading(true)
    setLoadFailed(false)
    try {
      const params = new URLSearchParams()
      if (locationFilters.search) params.set('search', locationFilters.search)
      if (locationFilters.serviceId) params.set('serviceId', locationFilters.serviceId)
      if (locationFilters.typeId) params.set('typeId', locationFilters.typeId)
      if (locationFilters.linkStatus) params.set('linkStatus', locationFilters.linkStatus)
      if (locationFilters.status) params.set('status', locationFilters.status)

      const res = await fetch(`/api/inventory/locations?${params}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (seq !== requestSeq.current) return
      setLocationItems(data.items)
    } catch (err) {
      console.error(err)
      if (seq === requestSeq.current) setLoadFailed(true)
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [locationFilters])

  const fetchCredentials = useCallback(async () => {
    const seq = ++requestSeq.current
    setLoading(true)
    setLoadFailed(false)
    try {
      const params = new URLSearchParams()
      if (credentialFilters.search) params.set('search', credentialFilters.search)
      if (credentialFilters.serviceId) params.set('serviceId', credentialFilters.serviceId)
      if (credentialFilters.typeId) params.set('keyTypeId', credentialFilters.typeId)
      if (credentialFilters.status) params.set('status', credentialFilters.status)

      const res = await fetch(`/api/inventory/credentials?${params}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (seq !== requestSeq.current) return
      setCredentialItems(data.items)
    } catch (err) {
      console.error(err)
      if (seq === requestSeq.current) setLoadFailed(true)
    } finally {
      if (seq === requestSeq.current) setLoading(false)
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
        onTabChange={(tab) => updateView({ tab })}
      />

      <div className="mt-4 mb-4">
        <InventoryFilters
          tab={activeTab}
          locationFilters={locationFilters}
          credentialFilters={credentialFilters}
          onLocationFilterChange={(filters) => updateView({ locationFilters: filters })}
          onCredentialFilterChange={(filters) => updateView({ credentialFilters: filters })}
          services={activeTab === 'locations' ? locationServices : credentialServices}
        />
      </div>

      {loading ? (
        <LoadingIndicator />
      ) : loadFailed ? (
        <LoadError onRetry={activeTab === 'locations' ? fetchLocations : fetchCredentials} />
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
