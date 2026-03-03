'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import NextLink from 'next/link'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { SubstanceDetailHeader } from './components/substance-detail-header'
import { SubstanceInfoSection } from '../../[nhiId]/components/substance-info-section'
import { LinkedLocationsSection } from './components/linked-locations-section'
import { AuditHistorySection } from '../../[nhiId]/components/audit-history-section'
import { DeleteConfirmDialog } from './components/delete-confirm-dialog'
import { UnlinkConfirmDialog } from './components/unlink-confirm-dialog'
import { AddLocationDialog } from './components/add-location-dialog'
import { SubstanceEditForm } from './components/substance-edit-form'
import { AdminListSection } from '../../components/admin-list-section'
import { AddAdminDialog } from '../../components/add-admin-dialog'
import type { Admin } from '../../components/admin-list-section'
import type { OrganizationUser } from '../../components/add-admin-dialog'
import type { SubstanceInfo } from '../../[nhiId]/components/substance-info-section'
import type { LinkedLocation } from './components/linked-locations-section'
import type { AuditLogEntry } from '../../[nhiId]/components/audit-history-section'
import type { SubstanceEditFormData } from './components/substance-edit-form'

type SubstanceDetailData = {
  substance: SubstanceInfo & { createdAt: string }
  admins: Admin[]
  linkedLocations: LinkedLocation[]
  logs: AuditLogEntry[]
  hasMore: boolean
}

export default function SubstanceDetailPage() {
  const params = useParams()
  const router = useRouter()
  const substanceId = params.substanceId as string

  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<SubstanceDetailData | null>(null)
  const [showEditForm, setShowEditForm] = useState(false)
  const [editSubmitting, setEditSubmitting] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [showAddLocationDialog, setShowAddLocationDialog] = useState(false)
  const [unlinkTarget, setUnlinkTarget] = useState<{ id: string; identifier: string } | null>(null)
  const [isUnlinking, setIsUnlinking] = useState(false)
  const [showAddAdminDialog, setShowAddAdminDialog] = useState(false)
  const [adminSubmitting, setAdminSubmitting] = useState(false)
  const [adminRemoving, setAdminRemoving] = useState(false)
  const [users, setUsers] = useState<OrganizationUser[]>([])
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)

  const fetchDetail = useCallback(async () => {
    try {
      const res = await fetch(`/api/inventory/substances/${substanceId}`)
      if (!res.ok) throw new Error('Failed to fetch detail')
      const detailData = await res.json()
      setData(detailData)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [substanceId])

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

  async function handleEditSubmit(formData: SubstanceEditFormData) {
    setEditSubmitting(true)
    try {
      const body: Record<string, unknown> = {
        serviceName: formData.serviceName,
        keyType: formData.keyType,
      }
      if (formData.purpose) body.purpose = formData.purpose
      if (formData.permissions) body.permissions = formData.permissions
      if (formData.ownerTeamName) body.ownerTeamName = formData.ownerTeamName
      if (formData.sensitivityLevel) body.sensitivityLevel = formData.sensitivityLevel
      if (formData.rotationPeriodDays) body.rotationPeriodDays = Number(formData.rotationPeriodDays)
      body.lastRotatedAt = formData.lastRotatedAt
        ? new Date(formData.lastRotatedAt).toISOString()
        : null

      const res = await fetch(`/api/inventory/substances/${substanceId}`, {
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
      const res = await fetch(`/api/inventory/substances/${substanceId}/links`, {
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
      const res = await fetch(`/api/inventory/substances/${substanceId}/admins`, {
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
      const res = await fetch(`/api/inventory/substances/${substanceId}/admins`, {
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

  async function handleDelete() {
    setIsDeleting(true)
    try {
      const res = await fetch(`/api/inventory/substances/${substanceId}`, {
        method: 'DELETE',
      })
      if (res.ok) {
        router.push('/inventory')
      }
    } finally {
      setIsDeleting(false)
      setShowDeleteDialog(false)
    }
  }

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span>読み込み中...</span>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="p-8">
        <NextLink href="/inventory" className="text-sm text-blue-600 hover:underline flex items-center gap-1 mb-4">
          <ArrowLeft className="w-4 h-4" />
          Inventory に戻る
        </NextLink>
        <p className="text-muted-foreground">データが見つかりませんでした。</p>
      </div>
    )
  }

  const editInitialData: SubstanceEditFormData = {
    serviceName: data.substance.serviceName,
    keyType: data.substance.keyType,
    purpose: data.substance.purpose ?? '',
    permissions: data.substance.permissions ?? '',
    ownerTeamName: data.substance.ownerTeamName ?? '',
    sensitivityLevel: data.substance.sensitivityLevel,
    rotationPeriodDays: data.substance.rotationPeriodDays?.toString() ?? '',
    lastRotatedAt: data.substance.lastRotatedAt ? data.substance.lastRotatedAt.split('T')[0] ?? '' : '',
  }

  return (
    <div className="p-8 max-w-4xl">
      <NextLink href="/inventory" className="text-sm text-blue-600 hover:underline flex items-center gap-1 mb-4">
        <ArrowLeft className="w-4 h-4" />
        Inventory に戻る
      </NextLink>

      <SubstanceDetailHeader
        serviceName={data.substance.serviceName}
        keyType={data.substance.keyType}
        status={data.substance.status}
        onEdit={() => setShowEditForm(!showEditForm)}
        onDelete={() => setShowDeleteDialog(true)}
      />

      <div className="space-y-6">
        {showEditForm ? (
          <SubstanceEditForm
            initialData={editInitialData}
            onSubmit={handleEditSubmit}
            onCancel={() => setShowEditForm(false)}
            isSubmitting={editSubmitting}
          />
        ) : (
          <SubstanceInfoSection substance={data.substance} />
        )}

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

        <AuditHistorySection logs={data.logs} />

        {data.hasMore && (
          <div className="text-center">
            <NextLink
              href={`/inventory/substances/${substanceId}/history`}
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
        substanceId={substanceId}
        onLinked={() => fetchDetail()}
      />

      <UnlinkConfirmDialog
        open={unlinkTarget !== null}
        locationIdentifier={unlinkTarget?.identifier ?? ''}
        isUnlinking={isUnlinking}
        onConfirm={handleUnlinkConfirm}
        onCancel={() => setUnlinkTarget(null)}
      />

      <DeleteConfirmDialog
        open={showDeleteDialog}
        serviceName={data.substance.serviceName}
        isDeleting={isDeleting}
        onConfirm={handleDelete}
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
