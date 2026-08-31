'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams } from 'next/navigation'
import NextLink from 'next/link'
import { ArrowLeft, Loader2 } from 'lucide-react'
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
import type { CredentialInfo } from './components/credential-info-section'
import type { RelatedLocation } from './components/related-locations-section'
import type { AuditLogEntry } from '../components/audit-history-section'

type DetailData = {
  location: LocationInfo
  credential: CredentialInfo | null
  admins: Admin[]
  relatedLocations: RelatedLocation[]
}

export default function InventoryDetailPage() {
  const params = useParams()
  const nhiId = params.nhiId as string

  const [loading, setLoading] = useState(true)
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
    try {
      const HISTORY_PREVIEW_LIMIT = 5
      const [detailRes, historyRes] = await Promise.all([
        fetch(`/api/inventory/${nhiId}`),
        fetch(`/api/inventory/${nhiId}/history?limit=${HISTORY_PREVIEW_LIMIT}`),
      ])
      if (!detailRes.ok) throw new Error('Failed to fetch detail')
      if (!historyRes.ok) throw new Error('Failed to fetch history')

      const detailData = await detailRes.json()
      const historyData = await historyRes.json()

      setData(detailData)
      setLogs(historyData.logs)
      setHasMoreLogs(historyData.hasMore ?? false)
    } catch (err) {
      console.error(err)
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
          identifier: formData.identifier,
          serviceId: formData.serviceId,
          typeId: formData.typeId,
          note: formData.note ? formData.note : null,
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
        const data = await res.json().catch(() => ({}))
        const reason = typeof data.error === 'string' ? data.error : null
        setDeleteError(reason ? `削除に失敗しました: ${reason}` : '削除に失敗しました。時間をおいて再度お試しください。')
        return
      }
      setShowDeleteDialog(false)
      await fetchDetail()
    } catch (err) {
      console.error(err)
      setDeleteError('削除に失敗しました。通信環境を確認して再度お試しください。')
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
        const data = await res.json().catch(() => ({}))
        const reason = typeof data.error === 'string' ? data.error : null
        setRestoreError(reason ? `復元に失敗しました: ${reason}` : '復元に失敗しました。時間をおいて再度お試しください。')
      }
    } catch (err) {
      console.error(err)
      setRestoreError('復元に失敗しました。通信環境を確認して再度お試しください。')
    }
  }

  async function handleAddAdmin(userId: string) {
    setAdminSubmitting(true)
    try {
      const res = await fetch(`/api/inventory/${nhiId}/admins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      })
      if (res.ok) { setShowAddAdminDialog(false)
        await fetchDetail()
      }
    } finally {
      setAdminSubmitting(false)
    }
  }

  async function handleRemoveAdmin(userId: string) {
    setAdminRemoving(true)
    try {
      const res = await fetch(`/api/inventory/${nhiId}/admins`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      })
      if (res.ok) {
        await fetchDetail()
      }
    } finally {
      setAdminRemoving(false)
    }
  }

  if (loading) {
    return (
      <div className="p-4 sm:p-8 flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span>読み込み中...</span>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="p-4 sm:p-8">
        <NextLink href="/inventory" className="text-sm text-blue-600 hover:underline flex items-center gap-1 mb-4">
          <ArrowLeft className="w-4 h-4" />
          Inventory に戻る
        </NextLink>
        <p className="text-muted-foreground">データが見つかりませんでした。</p>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-8 max-w-4xl">
      <NextLink href="/inventory" className="text-sm text-blue-600 hover:underline flex items-center gap-1 mb-4">
        <ArrowLeft className="w-4 h-4" />
        Inventory に戻る
      </NextLink>

      <LocationDetailHeader
        identifier={data.location.identifier}
        isLinked={data.credential !== null}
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
        <p role="alert" className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {restoreError}
        </p>
      )}

      <div className="space-y-6">
        {showEditForm ? (
          <LocationEditForm
            initialData={{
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

        {data.credential ? (
          <section className="border rounded-lg p-5 bg-white">
            <h3 className="text-sm font-semibold text-gray-900 mb-3">紐付けされた Credential</h3>
            <div className="flex flex-col gap-2 p-3 border rounded-md bg-gray-50 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
                <span className="text-xs text-gray-400 shrink-0">
                  {data.credential.service.name}
                </span>
                <NextLink
                  href={`/inventory/credentials/${data.credential.id}`}
                  className="text-sm text-blue-600 hover:underline break-all"
                >
                  {data.credential.keyType.name}
                  {data.credential.identifierHint && (
                    <span className="ml-1 font-mono text-gray-500">({data.credential.identifierHint})</span>
                  )}
                </NextLink>
              </div>
              <span className="text-xs text-gray-400 shrink-0">
                {data.credential.sensitivityLevel}
              </span>
            </div>
          </section>
        ) : (
          <section className="border rounded-lg p-5 bg-white">
            <h3 className="text-sm font-semibold text-gray-900 mb-4">Credential 情報</h3>
            <div className="text-center py-6">
              <p className="text-sm text-gray-500 mb-3">
                この NHI にはまだ Credential が紐付けられていません。
              </p>
              <button
                onClick={() => setShowCredentialDialog(true)}
                className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
              >
                Credential を登録する
              </button>
            </div>
          </section>
        )}

        <AdminListSection
          admins={data.admins}
          onRemove={handleRemoveAdmin}
          onAddClick={() => setShowAddAdminDialog(true)}
          isRemoving={adminRemoving}
        />

        {data.credential && (
          <RelatedLocationsSection locations={data.relatedLocations} />
        )}

        <AuditHistorySection logs={logs} />

        {hasMoreLogs && (
          <div className="text-center">
            <NextLink
              href={`/inventory/${nhiId}/history`}
              className="text-sm text-blue-600 hover:underline"
            >
              もっと見る
            </NextLink>
          </div>
        )}
      </div>

      <DeleteLocationDialog
        open={showDeleteDialog}
        identifier={data.location.identifier}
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

      {!data.credential && (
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
    </div>
  )
}
