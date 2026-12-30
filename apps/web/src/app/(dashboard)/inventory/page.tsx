'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { Plus } from 'lucide-react'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Button } from '@/components/ui/button'
import { Page, PageHeader } from '@/components/ui/page'
import { Pagination, type PaginationProps } from '@/components/ui/pagination'
import { useListView } from '@/hooks/use-list-view'
import { useCredentialServiceOptions, useLocationOptions } from '@/hooks/use-service-options'
import { apiErrorMessage, type SubmitResult } from '@/lib/api-error'
import { InventoryTabs } from './components/inventory-tabs'
import { InventoryFilters } from './components/inventory-filters'
import { LocationTable } from './components/location-table'
import { CredentialTable } from './components/credential-table'
import { CreateCredentialDialog } from './components/create-credential-dialog'
import { CreateLocationDialog } from './components/create-location-dialog'
import { requestCreateCredential } from './create-credential-request'
import { parseInventoryView, toInventoryQuery } from './inventory-view'
import type { CreateCredentialFormData } from './components/create-credential-dialog'
import type { CreateLocationFormData } from './components/create-location-dialog'
import type { LocationItem } from './components/location-table'
import type { CredentialItem } from './components/credential-table'

const PER_PAGE = 50

export default function InventoryPage() {
  const [view, updateView] = useListView({
    path: '/inventory',
    parse: parseInventoryView,
    toQuery: toInventoryQuery,
  })
  const { tab: activeTab, locationFilters, credentialFilters, page } = view
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [locationItems, setLocationItems] = useState<LocationItem[]>([])
  const [credentialItems, setCredentialItems] = useState<CredentialItem[]>([])
  const [pageInfo, setPageInfo] = useState<Pick<PaginationProps, 'totalPages' | 'totalCount'>>({ totalPages: 0, totalCount: 0 })
  const { services: locationServices } = useLocationOptions(activeTab === 'locations')
  const { services: credentialServices } = useCredentialServiceOptions(activeTab === 'credentials')

  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [createLocationDialogOpen, setCreateLocationDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // 検索欄の入力・フィルタ変更ごとに取得するため、後から出したリクエストの結果だけを反映する
  // （応答が前後すると古い検索条件の結果で一覧が上書きされる）
  // タブをまたいでも読み込み状態は 1 つなので、連番もタブで共有する
  const requestSeq = useRef(0)

  /** 取得したページの情報を反映する。アーカイブなどで件数が減り、開いていたページがなくなったら、最後のページを開いて false を返す */
  const applyPageInfo = useCallback(
    (pagination: { totalPages: number; totalCount: number }) => {
      const lastPage = Math.max(1, pagination.totalPages)
      if (page > lastPage) {
        updateView({ page: lastPage })
        return false
      }
      setPageInfo({ totalPages: pagination.totalPages, totalCount: pagination.totalCount })
      return true
    },
    [page, updateView],
  )

  const fetchLocations = useCallback(async () => {
    const seq = ++requestSeq.current
    setLoading(true)
    setLoadFailed(false)
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(PER_PAGE) })
      if (locationFilters.search) params.set('search', locationFilters.search)
      if (locationFilters.serviceId) params.set('serviceId', locationFilters.serviceId)
      if (locationFilters.typeId) params.set('typeId', locationFilters.typeId)
      if (locationFilters.linkStatus) params.set('linkStatus', locationFilters.linkStatus)
      if (locationFilters.status) params.set('status', locationFilters.status)

      const res = await fetch(`/api/inventory/locations?${params}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (seq !== requestSeq.current) return
      if (!applyPageInfo(data.pagination)) return
      setLocationItems(data.items)
    } catch (err) {
      console.error(err)
      if (seq === requestSeq.current) setLoadFailed(true)
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [locationFilters, page, applyPageInfo])

  const fetchCredentials = useCallback(async () => {
    const seq = ++requestSeq.current
    setLoading(true)
    setLoadFailed(false)
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(PER_PAGE) })
      if (credentialFilters.search) params.set('search', credentialFilters.search)
      if (credentialFilters.serviceId) params.set('serviceId', credentialFilters.serviceId)
      if (credentialFilters.typeId) params.set('keyTypeId', credentialFilters.typeId)
      if (credentialFilters.status) params.set('status', credentialFilters.status)

      const res = await fetch(`/api/inventory/credentials?${params}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (seq !== requestSeq.current) return
      if (!applyPageInfo(data.pagination)) return
      setCredentialItems(data.items)
    } catch (err) {
      console.error(err)
      if (seq === requestSeq.current) setLoadFailed(true)
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [credentialFilters, page, applyPageInfo])

  /** 追加したものは先頭に並ぶため、1 ページ目を開いて取得し直す */
  function showFirstPage() {
    if (page !== 1) updateView({ page: 1 })
    else if (activeTab === 'locations') fetchLocations()
    else fetchCredentials()
  }

  async function handleCreateCredential(data: CreateCredentialFormData): Promise<SubmitResult> {
    setIsSubmitting(true)
    const result = await requestCreateCredential(data)
    if (result.ok) {
      setCreateDialogOpen(false)
      showFirstPage()
    }
    setIsSubmitting(false)
    return result
  }

  async function handleCreateLocation(data: CreateLocationFormData): Promise<SubmitResult> {
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/inventory/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: data.name.trim() || undefined,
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
      showFirstPage()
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
    <Page>
      <PageHeader
        title="Inventory"
        actions={
          activeTab === 'locations' ? (
            <Button variant="primary" icon={<Plus />} onClick={() => setCreateLocationDialogOpen(true)}>
              Location を追加
            </Button>
          ) : (
            <Button variant="primary" icon={<Plus />} onClick={() => setCreateDialogOpen(true)}>
              Credential を追加
            </Button>
          )
        }
      />

      <InventoryTabs
        activeTab={activeTab}
        onTabChange={(tab) => updateView({ tab, page: 1 })}
      />

      <div className="mt-4 mb-4">
        <InventoryFilters
          tab={activeTab}
          locationFilters={locationFilters}
          credentialFilters={credentialFilters}
          onLocationFilterChange={(filters) => updateView({ locationFilters: filters, page: 1 })}
          onCredentialFilterChange={(filters) => updateView({ credentialFilters: filters, page: 1 })}
          services={activeTab === 'locations' ? locationServices : credentialServices}
        />
      </div>

      {loading ? (
        <LoadingIndicator />
      ) : loadFailed ? (
        <LoadError onRetry={activeTab === 'locations' ? fetchLocations : fetchCredentials} />
      ) : (
        <>
          {activeTab === 'locations' ? (
            <LocationTable items={locationItems} />
          ) : (
            <CredentialTable items={credentialItems} />
          )}
          <Pagination page={page} {...pageInfo} onChange={(next) => updateView({ page: next })} />
        </>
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
    </Page>
  )
}
