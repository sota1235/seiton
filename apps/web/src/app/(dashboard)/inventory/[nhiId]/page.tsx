'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams } from 'next/navigation'
import NextLink from 'next/link'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { LinkStatusBadge } from '../components/link-status-badge'
import { LocationInfoSection } from './components/location-info-section'
import { CredentialInfoSection } from './components/credential-info-section'
import { PermissionsSection } from '../components/permissions-section'
import { RelatedLocationsSection } from './components/related-locations-section'
import { AuditHistorySection } from '../components/audit-history-section'
import { AddCredentialDialog } from './components/add-credential-dialog'
import { EditableField } from './components/editable-field'
import { AdminListSection } from '../components/admin-list-section'
import { AddAdminDialog } from '../components/add-admin-dialog'
import type { Admin } from '../components/admin-list-section'
import type { OrganizationUser } from '../components/add-admin-dialog'
import type { LocationInfo } from './components/location-info-section'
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

  async function handleMetadataUpdate(field: string, value: string) {
    const res = await fetch(`/api/inventory/${nhiId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ metadata: { [field]: value } }),
    })
    if (res.ok) {
      await fetchDetail()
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

  return (
    <div className="p-8 max-w-4xl">
      <NextLink href="/inventory" className="text-sm text-blue-600 hover:underline flex items-center gap-1 mb-4">
        <ArrowLeft className="w-4 h-4" />
        Inventory に戻る
      </NextLink>

      <div className="flex items-center gap-3 mb-6">
        <h2 className="text-xl font-bold font-mono min-w-0 truncate">{data.location.identifier}</h2>
        <LinkStatusBadge isLinked={data.credential !== null} />
      </div>

      <div className="space-y-6">
        <LocationInfoSection location={data.location} />

        <CredentialInfoSection
          credential={data.credential}
          onEnrichClick={() => setShowCredentialDialog(true)}
          renderEditableField={
            data.credential
              ? (field, value) => (
                  <EditableField
                    value={value}
                    onSave={(v) => handleMetadataUpdate(field, v)}
                  />
                )
              : undefined
          }
        />

        {data.credential && (
          <PermissionsSection permissions={data.credential.permissions} />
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
