'use client'
import { apiErrorMessage, mutateOrAlert } from '@/lib/api-error'

import { useEffect, useState, useCallback } from 'react'
import { useParams } from 'next/navigation'
import { Page } from '@/components/ui/page'
import { ErrorBanner } from '@/components/error-banner'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { InventoryBackLink } from '../components/inventory-back-link'
import { LocationDetailHeader } from './components/location-detail-header'
import { LocationInfoSection } from './components/location-info-section'
import { LocationEditForm } from './components/location-edit-form'
import { DeleteLocationDialog } from './components/delete-location-dialog'
import { RelatedLocationsSection } from './components/related-locations-section'
import { AuditHistorySection } from '../components/audit-history-section'
import { AddCredentialDialog } from './components/add-credential-dialog'
import { AdminListSection } from '../components/admin-list-section'
import { AddAdminDialog } from '../components/add-admin-dialog'
import type { Admin } from '../components/admin-list-section'
import type { OrganizationUser } from '../components/add-admin-dialog'
import type { LocationInfo } from './components/location-info-section'
import type { LocationEditFormData, LocationEditSubmitResult } from './components/location-edit-form'
import { LinkedCredentialsSection, type LinkedCredential } from './components/linked-credentials-section'
import type { RelatedLocation } from './components/related-locations-section'
import type { AuditLogEntry } from '../components/audit-history-section'

type DetailData = {
  location: LocationInfo
  credentials: LinkedCredential[]
  admins: Admin[]
  relatedLocations: RelatedLocation[]
}

export default function InventoryDetailPage() {
  const params = useParams()
  const nhiId = params.nhiId as string

  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [data, setData] = useState<DetailData | null>(null)
  const [logs, setLogs] = useState<AuditLogEntry[]>([])
  const [hasMoreLogs, setHasMoreLogs] = useState(false)
  const [showCredentialDialog, setShowCredentialDialog] = useState(false)
  const [showEditForm, setShowEditForm] = useState(false)
  const [editSubmitting, setEditSubmitting] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [showAddAdminDialog, setShowAddAdminDialog] = useState(false)
  const [adminSubmitting, setAdminSubmitting] = useState(false)
  const [adminRemoving, setAdminRemoving] = useState(false)
  const [users, setUsers] = useState<OrganizationUser[]>([])
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)

  const fetchDetail = useCallback(async () => {
    setLoading(true)
    setLoadFailed(false)
    try {
      const HISTORY_PREVIEW_LIMIT = 5
      const [detailRes, historyRes] = await Promise.all([
        fetch(`/api/inventory/${nhiId}`),
        fetch(`/api/inventory/${nhiId}/history?limit=${HISTORY_PREVIEW_LIMIT}`),
      ])
      if (detailRes.status === 404) {
        setData(null)
        return
      }
      if (!detailRes.ok) throw new Error('Failed to fetch detail')
      if (!historyRes.ok) throw new Error('Failed to fetch history')

      const detailData = await detailRes.json()
      const historyData = await historyRes.json()

      setData(detailData)
      setLogs(historyData.logs)
      setHasMoreLogs(historyData.hasMore ?? false)
    } catch (err) {
      console.error(err)
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [nhiId])

  const fetchUsers = useCallback(async () => {
    try {
      const res = await fetch('/api/users')
      if (!res.ok) throw new Error('Failed to fetch users')
      const usersData = await res.json()
      setUsers(usersData.items)
      setCurrentUserId(usersData.currentUserId)
    } catch (err) {
      console.error(err)
    }
  }, [])

  useEffect(() => {
    fetchDetail()
    fetchUsers()
  }, [fetchDetail, fetchUsers])

  async function handleEditSubmit(formData: LocationEditFormData): Promise<LocationEditSubmitResult> {
    setEditSubmitting(true)
    try {
      const res = await fetch(`/api/inventory/locations/${nhiId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name,
          // スキャナ由来の Location は、名前以外を送ると拒否される
          ...(data?.location.isManual && {
            identifier: formData.identifier,
            serviceId: formData.serviceId,
            typeId: formData.typeId,
            note: formData.note ? formData.note : null,
          }),
        }),
      })
      if (!res.ok) {
        // 原因（重複・権限不足・スキャナ由来等）は API のメッセージを表示する
        const data = await res.json().catch(() => ({}))
        return typeof data.error === 'string'
          ? data.error
          : '保存に失敗しました。時間をおいて再度お試しください。'
      }

      setShowEditForm(false)
      await fetchDetail()
      return null
    } catch (err) {
      console.error(err)
      return '保存に失敗しました。通信環境を確認して再度お試しください。'
    } finally {
      setEditSubmitting(false)
    }
  }

  async function handleDelete() {
    setIsDeleting(true)
    setDeleteError(null)
    try {
      const res = await fetch(`/api/inventory/locations/${nhiId}`, { method: 'DELETE' })
      if (!res.ok) {
        // 失敗を握りつぶすとダイアログだけ閉じ、削除できたと誤解される。
        // 理由（スキャナ由来・権限不足等）は API のメッセージをそのまま添える
        const reason = await apiErrorMessage(res, '')
        setDeleteError(reason ? `アーカイブに失敗しました: ${reason}` : 'アーカイブに失敗しました。時間をおいて再度お試しください。')
        return
      }
      setShowDeleteDialog(false)
      await fetchDetail()
    } catch (err) {
      console.error(err)
      setDeleteError('アーカイブに失敗しました。通信環境を確認して再度お試しください。')
    } finally {
      setIsDeleting(false)
    }
  }

  async function handleRestore() {
    setRestoreError(null)
    try {
      const res = await fetch(`/api/inventory/locations/${nhiId}/restore`, { method: 'POST' })
      if (res.ok) {
        await fetchDetail()
      } else {
        // 削除ダイアログは閉じているため、ダイアログ用の deleteError ではなく
        // ページ上のバナーに出す（同一識別子の衝突など、ユーザーが解消すべき理由を含む）
        const reason = await apiErrorMessage(res, '')
        setRestoreError(reason ? `復元に失敗しました: ${reason}` : '復元に失敗しました。時間をおいて再度お試しください。')
      }
    } catch (err) {
      console.error(err)
      setRestoreError('復元に失敗しました。通信環境を確認して再度お試しください。')
    }
  }

  async function handleAddAdmin(userId: string) {
    setAdminSubmitting(true)
    const res = await mutateOrAlert(
      `/api/inventory/${nhiId}/admins`,
      { method: 'POST', json: { userId } },
      '管理者の追加に失敗しました。',
    )
    if (res) {
      setShowAddAdminDialog(false)
      await fetchDetail()
    }
    setAdminSubmitting(false)
  }

  async function handleRemoveAdmin(userId: string) {
    setAdminRemoving(true)
    const res = await mutateOrAlert(
      `/api/inventory/${nhiId}/admins`,
      { method: 'DELETE', json: { userId } },
      '管理者を外せませんでした。',
    )
    if (res) await fetchDetail()
    setAdminRemoving(false)
  }

  if (loading) {
    return (
      <LoadingIndicator className="p-4 sm:p-8 py-16" />
    )
  }

  if (loadFailed) {
    return (
      <Page>
        <InventoryBackLink fallbackTab="locations" />
        <LoadError onRetry={fetchDetail} />
      </Page>
    )
  }

  if (!data) {
    return (
      <Page>
        <InventoryBackLink fallbackTab="locations" />
        <p className="text-muted-foreground">データが見つかりませんでした。</p>
      </Page>
    )
  }

  return (
    <Page>
      <InventoryBackLink fallbackTab="locations" />

      <LocationDetailHeader
        title={data.location.name ?? data.location.identifier}
        isLinked={data.credentials.length > 0}
        isManual={data.location.isManual}
        isArchived={data.location.archivedAt !== null}
        managedIntegration={data.location.managedIntegration}
        onEdit={() => setShowEditForm(!showEditForm)}
        onDelete={() => {
          setDeleteError(null)
          setShowDeleteDialog(true)
        }}
        onRestore={handleRestore}
      />

      {restoreError && (
        <div className="mb-4">
          <ErrorBanner message={restoreError} />
        </div>
      )}

      <div className="space-y-6">
        {showEditForm ? (
          <LocationEditForm
            nameOnly={!data.location.isManual}
            initialData={{
              name: data.location.name ?? '',
              identifier: data.location.identifier,
              serviceId: data.location.service.id,
              typeId: data.location.type.id,
              note: data.location.note ?? '',
            }}
            initialServiceName={data.location.service.name}
            initialTypeName={data.location.type.name}
            onSubmit={handleEditSubmit}
            onCancel={() => setShowEditForm(false)}
            isSubmitting={editSubmitting}
          />
        ) : (
          <LocationInfoSection location={data.location} />
        )}

        <LinkedCredentialsSection
          credentials={data.credentials}
          onRegister={data.location.archivedAt ? undefined : () => setShowCredentialDialog(true)}
        />

        <AdminListSection
          admins={data.admins}
          onRemove={handleRemoveAdmin}
          onAddClick={() => setShowAddAdminDialog(true)}
          isRemoving={adminRemoving}
        />

        <RelatedLocationsSection locations={data.relatedLocations} />

        <AuditHistorySection logs={logs} moreHref={hasMoreLogs ? `/inventory/${nhiId}/history` : undefined} />
      </div>

      <DeleteLocationDialog
        open={showDeleteDialog}
        locationName={data.location.name ?? data.location.identifier}
        isDeleting={isDeleting}
        error={deleteError}
        onConfirm={handleDelete}
        onCancel={() => {
          setShowDeleteDialog(false)
          setDeleteError(null)
        }}
      />

      <AddAdminDialog
        open={showAddAdminDialog}
        onClose={() => setShowAddAdminDialog(false)}
        onSubmit={handleAddAdmin}
        isSubmitting={adminSubmitting}
        existingAdminIds={data.admins.map((a) => a.userId)}
        users={users}
        currentUserId={currentUserId}
      />

      {data.credentials.length === 0 && (
        <AddCredentialDialog
          open={showCredentialDialog}
          onClose={() => setShowCredentialDialog(false)}
          locationId={data.location.id}
          nhiId={nhiId}
          onLinked={async () => { await fetchDetail() }}
          users={users}
          currentUserId={currentUserId}
        />
      )}
    </Page>
  )
}
