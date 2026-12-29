'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { Page } from '@/components/ui/page'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { InventoryBackLink } from '../../components/inventory-back-link'
import { CredentialDetailHeader } from './components/credential-detail-header'
import { CredentialInfoSection } from '../../[nhiId]/components/credential-info-section'
import { LinkedLocationsSection } from './components/linked-locations-section'
import { isIssuerDead } from '@seiton/shared'
import { usePermission } from '@/components/auth/permission-provider'
import { buttonClass } from '@/components/ui/button'
import { credentialLeakGuidance, type LeakView } from '@/lib/leak'
import { isValidConfigUrl } from '@/lib/utils'
import { LeakDismissalControl } from '../../../inbox/components/leak-dismissal-control'
import { LeakPlacesSection } from '../../../inbox/components/leak-places-section'
import { AuditHistorySection } from '../../components/audit-history-section'
import { apiErrorMessage, mutateOrAlert } from '@/lib/api-error'
import { DeleteConfirmDialog } from './components/delete-confirm-dialog'
import { PlannedActionDialog } from './components/planned-action-dialog'
import { CancelPlannedActionDialog } from './components/cancel-planned-action-dialog'
import { PlannedActionNoteSection } from './components/planned-action-note-section'
import { UnlinkConfirmDialog } from './components/unlink-confirm-dialog'
import { ReplaceKeyDialog } from './components/replace-key-dialog'
import { ReplacementInProgressSection } from './components/replacement-in-progress-section'
import { UndoReplacementDialog } from './components/undo-replacement-dialog'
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
  /** このキーが漏洩していれば、見つかった場所と対応の状況 */
  leak: LeakView | null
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

  const router = useRouter()
  const { can } = usePermission()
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
  // count は開いた回数。開き直したときに前回の入力を残さないよう key に使う
  const [replaceDialog, setReplaceDialog] = useState({ open: false, count: 0 })
  const [showUndoReplacementDialog, setShowUndoReplacementDialog] = useState(false)
  const [undoReplacementSubmitting, setUndoReplacementSubmitting] = useState(false)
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
    const body: Record<string, unknown> = {
      serviceId: formData.serviceId,
      keyTypeId: formData.keyTypeId,
    }
    // 変更した項目だけを送り、空にした項目は null で値を消す。
    // 変更していない項目を送ると監査ログに変更として残るため
    const name = formData.name.trim()
    if (name !== (data?.credential.name ?? '')) body.name = name === '' ? null : name
    if (formData.purpose !== (data?.credential.purpose ?? '')) body.purpose = formData.purpose.trim() || null
    if (formData.ownerTeamId !== (data?.credential.ownerTeamId ?? '')) body.ownerTeamId = formData.ownerTeamId || null
    if (formData.sensitivityLevel) body.sensitivityLevel = formData.sensitivityLevel
    if (formData.rotationPeriodDays !== String(data?.credential.rotationPeriodDays ?? '')) {
      body.rotationPeriodDays = formData.rotationPeriodDays ? Number(formData.rotationPeriodDays) : null
    }
    // 日付も変更したときだけ送る。フォームは日付までしか持たず、送ると記録済みの時刻が失われるため
    if (formData.lastRotatedAt !== toDateInputValue(data?.credential.lastRotatedAt)) {
      body.lastRotatedAt = formData.lastRotatedAt
        ? new Date(formData.lastRotatedAt).toISOString()
        : null
    }

    setEditSubmitting(true)
    const res = await mutateOrAlert(
      `/api/inventory/credentials/${credentialId}`,
      { method: 'PATCH', json: body },
      '保存に失敗しました。',
    )
    if (res) {
      // 先に閉じると、すぐ開き直したときに保存前の値が入る
      await fetchDetail()
      setShowEditForm(false)
    }
    setEditSubmitting(false)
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
    const res = await mutateOrAlert(
      `/api/inventory/credentials/${credentialId}/links`,
      { method: 'DELETE', json: { locationId: unlinkTarget.id } },
      '紐付けの解除に失敗しました。',
    )
    if (res) {
      setUnlinkTarget(null)
      await fetchDetail()
    }
    setIsUnlinking(false)
  }

  async function handleAddAdmin(userId: string) {
    setAdminSubmitting(true)
    const res = await mutateOrAlert(
      `/api/inventory/credentials/${credentialId}/admins`,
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
      `/api/inventory/credentials/${credentialId}/admins`,
      { method: 'DELETE', json: { userId } },
      '管理者を外せませんでした。',
    )
    if (res) await fetchDetail()
    setAdminRemoving(false)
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
    } catch (err) {
      console.error(err)
      setArchiveError('アーカイブに失敗しました。通信環境を確認して再度お試しください。')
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
    const res = await mutateOrAlert(
      `/api/inventory/credentials/${credentialId}/planned-action`,
      {
        method: 'POST',
        json: next === 'revoke' ? { plannedAction: next, note: note ?? null } : { plannedAction: null },
      },
      '廃止予定の変更に失敗しました。',
    )
    if (res) {
      setPlannedActionDialogMode(null)
      setShowCancelPlannedActionDialog(false)
      await fetchDetail()
    }
    setPlannedActionSubmitting(false)
  }

  async function handleUndoReplacement() {
    setUndoReplacementSubmitting(true)
    const res = await mutateOrAlert(
      `/api/inventory/credentials/${credentialId}/replacement`,
      { method: 'DELETE' },
      '入れ替えの記録を取り消せませんでした。',
    )
    if (res) {
      setShowUndoReplacementDialog(false)
      await fetchDetail()
    }
    setUndoReplacementSubmitting(false)
  }

  async function handleRestore() {
    const res = await mutateOrAlert(`/api/inventory/credentials/${credentialId}/restore`, { method: 'POST' }, '復元に失敗しました。')
    if (res) await fetchDetail()
  }

  if (loading) {
    return (
      <LoadingIndicator className="p-4 sm:p-8 py-16" />
    )
  }

  if (loadFailed) {
    return (
      <Page>
        <InventoryBackLink fallbackTab="credentials" />
        <LoadError
          onRetry={() => {
            setLoading(true)
            fetchDetail()
          }}
        />
      </Page>
    )
  }

  if (!data) {
    return (
      <Page>
        <InventoryBackLink fallbackTab="credentials" />
        <p className="text-muted-foreground">データが見つかりませんでした。</p>
      </Page>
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

  const { replaces, replacedBy } = data.credential
  const canUpdate = can('inventory', 'update')
  const canReplace =
    canUpdate && data.credential.status === 'active' && !replacedBy && !data.credential.managedIntegration
  // 古いキーがまだ発行元で使えるあいだだけ、失効までの案内を出す
  const isReplacementInProgress =
    data.credential.status === 'active' &&
    replaces?.status === 'active' &&
    !isIssuerDead(replaces.issuerStatus) &&
    !replaces.issuerMissingSince

  const { leak } = data
  const needsLeakResponse = leak !== null && leak.state !== 'resolved' && leak.dismissal === null
  const hasActiveLocations = data.linkedLocations.some((location) => !location.archivedAt)
  const linkedLocationsSection = (
    <LinkedLocationsSection
      locations={data.linkedLocations}
      onAddLocation={() => setShowAddLocationDialog(true)}
      onUnlink={handleUnlinkRequest}
    />
  )

  return (
    <Page>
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
        onReplace={
          canReplace ? () => setReplaceDialog((current) => ({ open: true, count: current.count + 1 })) : undefined
        }
      />

      {replaces && isReplacementInProgress && (
        <ReplacementInProgressSection replaces={replaces} serviceName={data.credential.service.name} />
      )}

      {data.credential.status === 'active' && data.credential.plannedAction === 'revoke' && (
        <PlannedActionNoteSection
          note={data.credential.plannedActionNote ?? null}
          onEdit={() => setPlannedActionDialogMode('edit')}
        />
      )}

      <div className="space-y-6">
        {leak && (
          <LeakPlacesSection
            leak={leak}
            description={credentialLeakGuidance(leak, hasActiveLocations)}
            actions={
              leak.state !== 'resolved' && (
                <>
                  {can('inventory', 'update') && (
                    <LeakDismissalControl
                      size="sm"
                      leak={leak}
                      onChanged={fetchDetail}
                    />
                  )}
                  {needsLeakResponse && data.credential.configUrl && isValidConfigUrl(data.credential.configUrl) && (
                    <a
                      href={data.credential.configUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={buttonClass({ variant: 'primary', size: 'sm' })}
                    >
                      {leak.serviceName} で{leak.state === 'inactive' ? '削除する' : '失効させる'}
                    </a>
                  )}
                </>
              )
            }
          />
        )}
        {/* 失効の前に差し替えが必要な場所なので、漏洩箇所のすぐ下に置く */}
        {needsLeakResponse && linkedLocationsSection}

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
          <CredentialInfoSection
            credential={data.credential}
            onUndoReplacement={canUpdate ? () => setShowUndoReplacementDialog(true) : undefined}
          />
        )}

        <AdminListSection
          admins={data.admins}
          onRemove={handleRemoveAdmin}
          onAddClick={() => setShowAddAdminDialog(true)}
          isRemoving={adminRemoving}
        />

        {!needsLeakResponse && linkedLocationsSection}

        <RelatedNotesSection credentialId={credentialId} />

        <AuditHistorySection
          logs={data.logs}
          moreHref={data.hasMore ? `/inventory/credentials/${credentialId}/history` : undefined}
        />
      </div>

      <ReplaceKeyDialog
        key={replaceDialog.count}
        open={replaceDialog.open}
        onClose={() => setReplaceDialog((current) => ({ ...current, open: false }))}
        credential={data.credential}
        canCreate={can('inventory', 'create')}
        onReplaced={(successorId) => router.push(`/inventory/credentials/${successorId}`)}
      />

      <UndoReplacementDialog
        open={showUndoReplacementDialog}
        isSubmitting={undoReplacementSubmitting}
        onConfirm={handleUndoReplacement}
        onCancel={() => setShowUndoReplacementDialog(false)}
      />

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
    </Page>
  )
}
