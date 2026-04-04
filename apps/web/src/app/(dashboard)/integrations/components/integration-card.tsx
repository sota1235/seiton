'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { InferSelectModel } from 'drizzle-orm'
import type { integrations } from '@seiton/db'
import { usePermission } from '@/components/auth/permission-provider'
import type { GCPIntegrationInfo, GitHubIntegrationInfo } from '../page'
import { CredentialDialog } from './credential-dialog'

type Integration = InferSelectModel<typeof integrations>

export function IntegrationCard({
  integration,
  gcpInfo,
  gitHubInfo,
  hasCredential,
}: {
  integration: Integration
  gcpInfo?: GCPIntegrationInfo | null
  gitHubInfo?: GitHubIntegrationInfo | null
  hasCredential?: boolean
}) {
  const router = useRouter()
  const { can } = usePermission()
  const [isDeleting, setIsDeleting] = useState(false)
  const [isScanning, setIsScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [showCredentialDialog, setShowCredentialDialog] = useState(false)

  const canScan = can('integration', 'trigger_scan')
  const canDelete = can('integration', 'delete')
  const canUpdate = can('integration', 'update')

  async function handleDisconnect() {
    if (!confirm(`「${integration.displayName}」の接続を切断しますか？`)) return
    setIsDeleting(true)
    await fetch(`/api/integrations/${integration.id}`, { method: 'DELETE' })
    router.refresh()
    setIsDeleting(false)
  }

  async function handleScan() {
    setIsScanning(true)
    setScanError(null)
    const res = await fetch(`/api/integrations/${integration.id}/scan`, { method: 'POST' })
    if (!res.ok) {
      const data = await res.json() as { error?: string }
      setScanError(data.error ?? 'スキャンに失敗しました')
    }
    router.refresh()
    setIsScanning(false)
  }

  return (
    <div className="p-4 border rounded-lg bg-white space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <StatusBadge status={integration.status} />
          <div>
            <p className="text-sm font-medium">{integration.displayName}</p>
            <p className="text-xs text-muted-foreground">
              {integration.lastScannedAt
                ? `最終スキャン: ${new Date(integration.lastScannedAt).toLocaleString('ja-JP')}`
                : '未スキャン'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canUpdate && (
            <button
              onClick={() => setShowCredentialDialog(true)}
              className="px-3 py-1.5 text-xs rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              {hasCredential ? '認証情報を更新' : '認証情報を設定'}
            </button>
          )}
          {canScan && (
            <button
              onClick={handleScan}
              disabled={isScanning || isDeleting}
              className="px-3 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
            >
              {isScanning ? 'スキャン中...' : 'スキャン実行'}
            </button>
          )}
          {canDelete && (
            <button
              onClick={handleDisconnect}
              disabled={isDeleting || isScanning}
              className="px-3 py-1.5 text-xs rounded-md border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
            >
              {isDeleting ? '切断中...' : '切断'}
            </button>
          )}
        </div>
      </div>
      {/* Credential 状態表示 */}
      <div className="flex items-center gap-2 text-xs">
        {hasCredential ? (
          <span className="text-green-600">認証情報設定済み</span>
        ) : (
          <span className="text-amber-600">認証情報未設定</span>
        )}
      </div>
      {integration.type === 'github' && gitHubInfo && (
        <div className="flex items-center gap-4 text-xs text-muted-foreground pt-1">
          {gitHubInfo.appId && (
            <span>App ID: <span className="font-mono">{gitHubInfo.appId}</span></span>
          )}
          {gitHubInfo.installationId && (
            <span>Installation ID: <span className="font-mono">{gitHubInfo.installationId}</span></span>
          )}
        </div>
      )}
      {integration.type === 'gcp' && gcpInfo && (
        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground pt-1">
          {gcpInfo.organizationId && (
            <span>
              Organization:{' '}
              {gcpInfo.organizationDisplayName
                ? <>{gcpInfo.organizationDisplayName} <span className="font-mono">(ID: {gcpInfo.organizationId})</span></>
                : <span className="font-mono">{gcpInfo.organizationId}</span>
              }
            </span>
          )}
          {gcpInfo.projectId && (
            <span>Project ID: <span className="font-mono">{gcpInfo.projectId}</span></span>
          )}
          {gcpInfo.serviceAccountEmail && (
            <span>
              Service Account:{' '}
              {gcpInfo.serviceAccountUniqueId && gcpInfo.projectId ? (
                <a
                  href={`https://console.cloud.google.com/iam-admin/serviceaccounts/details/${gcpInfo.serviceAccountUniqueId}?project=${gcpInfo.projectId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-blue-600 hover:underline"
                >
                  {gcpInfo.serviceAccountEmail}
                </a>
              ) : (
                <span className="font-mono">{gcpInfo.serviceAccountEmail}</span>
              )}
            </span>
          )}
        </div>
      )}
      {scanError && (
        <p className="text-xs text-red-600">{scanError}</p>
      )}

      <CredentialDialog
        open={showCredentialDialog}
        onClose={() => setShowCredentialDialog(false)}
        integrationId={integration.id}
        integrationType={integration.type}
        hasExistingCredential={hasCredential ?? false}
        onSaved={() => router.refresh()}
      />
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    active: 'bg-green-500',
    error: 'bg-red-500',
    disconnected: 'bg-gray-400',
  }
  return (
    <span className={`inline-block w-2 h-2 rounded-full ${colors[status] ?? 'bg-gray-400'}`} />
  )
}
