'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams } from 'next/navigation'
import NextLink from 'next/link'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { SeverityBadge } from '../components/severity-badge'
import { LinkStatusBadge } from '../components/link-status-badge'
import { LocationInfoSection } from './components/location-info-section'
import { SubstanceInfoSection } from './components/substance-info-section'
import { RisksSection } from './components/risks-section'
import { RelatedLocationsSection } from './components/related-locations-section'
import { AuditHistorySection } from './components/audit-history-section'
import { EnrichmentForm } from './components/enrichment-form'
import { EditableField } from './components/editable-field'
import { AdminListSection } from '../components/admin-list-section'
import { AddAdminDialog } from '../components/add-admin-dialog'
import type { Admin } from '../components/admin-list-section'
import type { OrganizationUser } from '../components/add-admin-dialog'
import type { EnrichmentFormData } from './components/enrichment-form'
import type { SeverityLevel } from '../components/severity-badge'
import type { LocationInfo } from './components/location-info-section'
import type { SubstanceInfo } from './components/substance-info-section'
import type { RiskItem } from './components/risks-section'
import type { RelatedLocation } from './components/related-locations-section'
import type { AuditLogEntry } from './components/audit-history-section'

type DetailData = {
  location: LocationInfo
  substance: SubstanceInfo | null
  admins: Admin[]
  risks: RiskItem[]
  relatedLocations: RelatedLocation[]
}

export default function InventoryDetailPage() {
  const params = useParams()
  const nhiId = params.nhiId as string

  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<DetailData | null>(null)
  const [logs, setLogs] = useState<AuditLogEntry[]>([])
  const [showEnrichForm, setShowEnrichForm] = useState(false)
  const [enrichSubmitting, setEnrichSubmitting] = useState(false)
  const [showAddAdminDialog, setShowAddAdminDialog] = useState(false)
  const [adminSubmitting, setAdminSubmitting] = useState(false)
  const [adminRemoving, setAdminRemoving] = useState(false)
  const [users, setUsers] = useState<OrganizationUser[]>([])
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)

  const fetchDetail = useCallback(async () => {
    setLoading(true)
    try {
      const [detailRes, historyRes] = await Promise.all([
        fetch(`/api/inventory/${nhiId}`),
        fetch(`/api/inventory/${nhiId}/history`),
      ])
      if (!detailRes.ok) throw new Error('Failed to fetch detail')
      if (!historyRes.ok) throw new Error('Failed to fetch history')

      const detailData = await detailRes.json()
      const historyData = await historyRes.json()

      setData(detailData)
      setLogs(historyData.logs)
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

  async function handleEnrichSubmit(formData: EnrichmentFormData) {
    setEnrichSubmitting(true)
    try {
      const body: Record<string, unknown> = {
        serviceName: formData.serviceName,
        keyType: formData.keyType,
      }
      if (formData.purpose) body.purpose = formData.purpose
      if (formData.permissions) body.permissions = formData.permissions
      if (formData.ownerTeamId) body.ownerTeamId = formData.ownerTeamId
      if (formData.ownerTeamName) body.ownerTeamName = formData.ownerTeamName
      if (formData.sensitivityLevel) body.sensitivityLevel = formData.sensitivityLevel
      if (formData.rotationPeriodDays) body.rotationPeriodDays = Number(formData.rotationPeriodDays)
      if (formData.identifierHint) body.identifierHint = formData.identifierHint
      if (formData.adminUserIds.length > 0) body.adminUserIds = formData.adminUserIds

      const res = await fetch(`/api/inventory/${nhiId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enrichment: body }),
      })
      if (res.ok) {
        setShowEnrichForm(false)
        await fetchDetail()
      }
    } finally {
      setEnrichSubmitting(false)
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

  const highestRisk = data.risks.reduce<string | null>((max, risk) => {
    const order: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 }
    if (!max) return risk.severity
    return (order[risk.severity] ?? 0) > (order[max] ?? 0) ? risk.severity : max
  }, null)

  return (
    <div className="p-8 max-w-4xl">
      <NextLink href="/inventory" className="text-sm text-blue-600 hover:underline flex items-center gap-1 mb-4">
        <ArrowLeft className="w-4 h-4" />
        Inventory に戻る
      </NextLink>

      <div className="flex items-center gap-3 mb-6">
        <h2 className="text-xl font-bold font-mono min-w-0 truncate">{data.location.identifier}</h2>
        <LinkStatusBadge isLinked={data.substance !== null} />
        <SeverityBadge severity={highestRisk as SeverityLevel | null} />
      </div>

      <div className="space-y-6">
        <LocationInfoSection location={data.location} />

        <SubstanceInfoSection
          substance={data.substance}
          onEnrichClick={() => setShowEnrichForm(!showEnrichForm)}
          renderEditableField={
            data.substance
              ? (field, value) => (
                  <EditableField
                    value={value}
                    onSave={(v) => handleMetadataUpdate(field, v)}
                  />
                )
              : undefined
          }
        />

        {showEnrichForm && !data.substance && (
          <EnrichmentForm
            onSubmit={handleEnrichSubmit}
            onCancel={() => setShowEnrichForm(false)}
            isSubmitting={enrichSubmitting}
            users={users}
            currentUserId={currentUserId}
          />
        )}

        <AdminListSection
          admins={data.admins}
          onRemove={handleRemoveAdmin}
          onAddClick={() => setShowAddAdminDialog(true)}
          isRemoving={adminRemoving}
        />

        <RisksSection risks={data.risks} />

        {data.substance && (
          <RelatedLocationsSection locations={data.relatedLocations} />
        )}

        <AuditHistorySection logs={logs} />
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
    </div>
  )
}
