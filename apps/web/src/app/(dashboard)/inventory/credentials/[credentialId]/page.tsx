'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams } from 'next/navigation'
import NextLink from 'next/link'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { InventoryBackLink } from '../../components/inventory-back-link'
import { CredentialDetailHeader } from './components/credential-detail-header'
import { CredentialInfoSection } from '../../[nhiId]/components/credential-info-section'
import { PermissionsSection } from '../../components/permissions-section'
import { LinkedLocationsSection } from './components/linked-locations-section'
import { AuditHistorySection } from '../../components/audit-history-section'
import { apiErrorMessage } from '@/lib/api-error'
import { DeleteConfirmDialog } from './components/delete-confirm-dialog'
import { PlannedActionDialog } from './components/planned-action-dialog'
import { CancelPlannedActionDialog } from './components/cancel-planned-action-dialog'
import { PlannedActionNoteSection } from './components/planned-action-note-section'
import { UnlinkConfirmDialog } from './components/unlink-confirm-dialog'
import { AddLocationDialog } from './components/add-location-dialog'
import { CredentialEditForm } from './components/credential-edit-form'
import { AdminListSection } from '../../components/admin-list-section'
import { RelatedNotesSection } from '../../components/related-notes-section'
import { AddAdminDialog } from '../../components/add-admin-dialog'
import type { Admin } from '../../components/admin-list-section'
import type { OrganizationUser } from '../../components/add-admin-dialog'
import type { CredentialInfo } from '../../[nhiId]/components/credential-info-section'
import type { LinkedLocation } from './components/linked-locations-section'
import type { AuditLogEntry } from '../../components/audit-history-section'
import type { CredentialEditFormData } from './components/credential-edit-form'

type CredentialDetailData = {
  credential: CredentialInfo & { createdAt: string }
  admins: Admin[]
  linkedLocations: LinkedLocation[]
  logs: AuditLogEntry[]
  hasMore: boolean
}

/** 日付の入力欄（YYYY-MM-DD）の値にする。未設定なら空文字 */
function toDateInputValue(value: string | null | undefined): string {
  return value?.split('T')[0] ?? ''
}

export default function CredentialDetailPage() {
  const params = useParams()
  const credentialId = params.credentialId as string

  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [data, setData] = useState<CredentialDetailData | null>(null)
  const [showEditForm, setShowEditForm] = useState(false)
  const [editSubmitting, setEditSubmitting] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [archiveError, setArchiveError] = useState<string | null>(null)
  const [showAddLocationDialog, setShowAddLocationDialog] = useState(false)
  const [unlinkTarget, setUnlinkTarget] = useState<{ id: string; identifier: string } | null>(null)
  const [isUnlinking, setIsUnlinking] = useState(false)
  const [plannedActionDialogMode, setPlannedActionDialogMode] = useState<'declare' | 'edit' | null>(null)
  const [showCancelPlannedActionDialog, setShowCancelPlannedActionDialog] = useState(false)
  const [plannedActionSubmitting, setPlannedActionSubmitting] = useState(false)
  const [showAddAdminDialog, setShowAddAdminDialog] = useState(false)
  const [adminSubmitting, setAdminSubmitting] = useState(false)
  const [adminRemoving, setAdminRemoving] = useState(false)
  const [users, setUsers] = useState<OrganizationUser[]>([])
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)

  const fetchDetail = useCallback(async () => {
    try {
      const res = await fetch(`/api/inventory/credentials/${credentialId}`)
      if (res.status === 404) {
        setData(null)
        setLoadFailed(false)
        return
      }
      if (!res.ok) throw new Error('Failed to fetch detail')
      const detailData = await res.json()
      setData(detailData)
      setLoadFailed(false)
    } catch (err) {
      console.error(err)
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [credentialId])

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

  async function handleEditSubmit(formData: CredentialEditFormData) {
    setEditSubmitting(true)
    try {
      const body: Record<string, unknown> = {
        serviceId: formData.serviceId,
        keyTypeId: formData.keyTypeId,
      }
      // 名前は変更したときだけ送る（空にした場合は null で名前を消す）。
      // 変更していない項目を送ると監査ログに変更として残るため
      const name = formData.name.trim()
      if (name !== (data?.credential.name ?? '')) body.name = name === '' ? null : name
      if (formData.purpose) body.purpose = formData.purpose
      if (formData.ownerTeamId) body.ownerTeamId = formData.ownerTeamId
      if (formData.sensitivityLevel) body.sensitivityLevel = formData.sensitivityLevel
      if (formData.rotationPeriodDays) body.rotationPeriodDays = Number(formData.rotationPeriodDays)
      // 日付も変更したときだけ送る。フォームは日付までしか持たず、送ると記録済みの時刻が失われるため
      if (formData.lastRotatedAt !== toDateInputValue(data?.credential.lastRotatedAt)) {
        body.lastRotatedAt = formData.lastRotatedAt
          ? new Date(formData.lastRotatedAt).toISOString()
          : null
      }

      const res = await fetch(`/api/inventory/credentials/${credentialId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (res.ok) {
        setShowEditForm(false)
        await fetchDetail()
      }
    } finally {
      setEditSubmitting(false)
    }
  }

  function handleUnlinkRequest(locationId: string) {
    const location = data?.linkedLocations.find((loc) => loc.id === locationId)
    if (location) {
      setUnlinkTarget({ id: location.id, identifier: location.identifier })
    }
  }

  async function handleUnlinkConfirm() {
    if (!unlinkTarget) return
    setIsUnlinking(true)
    try {
      const res = await fetch(`/api/inventory/credentials/${credentialId}/links`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: unlinkTarget.id }),
      })
      if (res.ok) {
        setUnlinkTarget(null)
        await fetchDetail()
      }
    } catch (err) {
      console.error(err)
    } finally {
      setIsUnlinking(false)
    }
  }

  async function handleAddAdmin(userId: string) {
    setAdminSubmitting(true)
    try {
      const res = await fetch(`/api/inventory/credentials/${credentialId}/admins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      })
      if (res.ok) {
        setShowAddAdminDialog(false)
        await fetchDetail()
      }
    } finally {
      setAdminSubmitting(false)
    }
  }

  async function handleRemoveAdmin(userId: string) {
    setAdminRemoving(true)
    try {
      const res = await fetch(`/api/inventory/credentials/${credentialId}/admins`, {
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

  async function handleArchive() {
    setIsDeleting(true)
    setArchiveError(null)
    try {
      const res = await fetch(`/api/inventory/credentials/${credentialId}`, {
        method: 'DELETE',
      })
      if (res.ok) {
        setShowDeleteDialog(false)
        await fetchDetail()
      } else {
        // 発行元にまだ存在する（409）等の理由をダイアログ内に表示する
        setArchiveError(await apiErrorMessage(res, 'アーカイブに失敗しました'))
      }
    } finally {
      setIsDeleting(false)
    }
  }

  // ヘッダーのボタンからは直接 API を叩かず、宣言はメモ入力ダイアログ、
  // 取り消しはメモ削除の警告ダイアログを経由する
  function handlePlannedActionRequest(next: 'revoke' | null) {
    if (next === 'revoke') {
      setPlannedActionDialogMode('declare')
    } else {
      setShowCancelPlannedActionDialog(true)
    }
  }

  async function submitPlannedAction(next: 'revoke' | null, note?: string) {
    setPlannedActionSubmitting(true)
    try {
      const res = await fetch(`/api/inventory/credentials/${credentialId}/planned-action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next === 'revoke' ? { plannedAction: next, note: note ?? null } : { plannedAction: null }),
      })
      if (res.ok) {
        setPlannedActionDialogMode(null)
        setShowCancelPlannedActionDialog(false)
        await fetchDetail()
      }
    } catch (err) {
      console.error(err)
    } finally {
      setPlannedActionSubmitting(false)
    }
  }

  async function handleRestore() {
    try {
      const res = await fetch(`/api/inventory/credentials/${credentialId}/restore`, {
        method: 'POST',
      })
      if (res.ok) {
        await fetchDetail()
      }
    } catch (err) {
      console.error(err)
    }
  }

  if (loading) {
    return (
      <LoadingIndicator className="p-4 sm:p-8 py-16" />
    )
  }

  if (loadFailed) {
    return (
      <div className="p-4 sm:p-8">
        <InventoryBackLink fallbackTab="credentials" />
        <LoadError
          onRetry={() => {
            setLoading(true)
            fetchDetail()
          }}
        />
      </div>
    )
  }

  if (!data) {
    return (
      <div className="p-4 sm:p-8">
        <InventoryBackLink fallbackTab="credentials" />
        <p className="text-muted-foreground">データが見つかりませんでした。</p>
      </div>
    )
  }

  const editInitialData: CredentialEditFormData = {
    name: data.credential.name ?? '',
    serviceId: data.credential.service.id,
    keyTypeId: data.credential.keyType.id,
    purpose: data.credential.purpose ?? '',
    ownerTeamId: data.credential.ownerTeamId ?? '',
    sensitivityLevel: data.credential.sensitivityLevel,
    rotationPeriodDays: data.credential.rotationPeriodDays?.toString() ?? '',
    lastRotatedAt: toDateInputValue(data.credential.lastRotatedAt),
  }

  return (
    <div className="p-4 sm:p-8 max-w-4xl">
      <InventoryBackLink fallbackTab="credentials" />

      <CredentialDetailHeader
        name={data.credential.name ?? null}
        serviceName={data.credential.service.name}
        keyTypeName={data.credential.keyType.name}
        status={data.credential.status}
        issuerStatus={data.credential.issuerStatus ?? null}
        issuerMissingSince={data.credential.issuerMissingSince ?? null}
        plannedAction={data.credential.plannedAction ?? null}
        sourceIntegrationId={data.credential.sourceIntegrationId ?? null}
        sourceIntegrationStatus={data.credential.sourceIntegration?.status ?? null}
        managedIntegration={data.credential.managedIntegration}
        onEdit={() => setShowEditForm(!showEditForm)}
        onArchive={() => {
          setArchiveError(null)
          setShowDeleteDialog(true)
        }}
        onRestore={handleRestore}
        onSetPlannedAction={handlePlannedActionRequest}
      />

      {data.credential.status === 'active' && data.credential.plannedAction === 'revoke' && (
        <PlannedActionNoteSection
          note={data.credential.plannedActionNote ?? null}
          onEdit={() => setPlannedActionDialogMode('edit')}
        />
      )}

      <div className="space-y-6">
        {showEditForm ? (
          <CredentialEditForm
            initialData={editInitialData}
            initialServiceName={data.credential.service.name}
            initialKeyTypeName={data.credential.keyType.name}
            onSubmit={handleEditSubmit}
            onCancel={() => setShowEditForm(false)}
            isSubmitting={editSubmitting}
          />
        ) : (
          <CredentialInfoSection credential={data.credential} />
        )}

        <PermissionsSection permissions={data.credential.permissions} />

        <AdminListSection
          admins={data.admins}
          onRemove={handleRemoveAdmin}
          onAddClick={() => setShowAddAdminDialog(true)}
          isRemoving={adminRemoving}
        />

        <LinkedLocationsSection
          locations={data.linkedLocations}
          onAddLocation={() => setShowAddLocationDialog(true)}
          onUnlink={handleUnlinkRequest}
        />

        <RelatedNotesSection credentialId={credentialId} />

        <AuditHistorySection logs={data.logs} />

        {data.hasMore && (
          <div className="text-center">
            <NextLink
              href={`/inventory/credentials/${credentialId}/history`}
              className="text-sm text-blue-600 hover:underline"
            >
              もっと見る
            </NextLink>
          </div>
        )}
      </div>

      <AddLocationDialog
        open={showAddLocationDialog}
        onClose={() => setShowAddLocationDialog(false)}
        credentialId={credentialId}
        onLinked={() => fetchDetail()}
      />

      <UnlinkConfirmDialog
        open={unlinkTarget !== null}
        locationIdentifier={unlinkTarget?.identifier ?? ''}
        isUnlinking={isUnlinking}
        onConfirm={handleUnlinkConfirm}
        onCancel={() => setUnlinkTarget(null)}
      />

      <PlannedActionDialog
        // mode 遷移（closed ⇄ declare / edit）ごとに再マウントし、入力を初期値へリセットする
        key={plannedActionDialogMode ?? 'closed'}
        open={plannedActionDialogMode !== null}
        serviceName={data.credential.service.name}
        keyTypeName={data.credential.keyType.name}
        revocationGuide={data.credential.revocationGuide ?? null}
        mode={plannedActionDialogMode ?? 'declare'}
        initialNote={plannedActionDialogMode === 'edit' ? data.credential.plannedActionNote ?? '' : ''}
        isSubmitting={plannedActionSubmitting}
        onSubmit={(note) => submitPlannedAction('revoke', note)}
        onCancel={() => setPlannedActionDialogMode(null)}
      />

      <CancelPlannedActionDialog
        open={showCancelPlannedActionDialog}
        note={data.credential.plannedActionNote ?? null}
        isSubmitting={plannedActionSubmitting}
        onConfirm={() => submitPlannedAction(null)}
        onCancel={() => setShowCancelPlannedActionDialog(false)}
      />

      <DeleteConfirmDialog
        open={showDeleteDialog}
        serviceName={data.credential.service.name}
        isDeleting={isDeleting}
        error={archiveError}
        onConfirm={handleArchive}
        onCancel={() => setShowDeleteDialog(false)}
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
    </div>
  )
}
