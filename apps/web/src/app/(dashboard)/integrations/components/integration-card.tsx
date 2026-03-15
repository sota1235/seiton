'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { InferSelectModel } from 'drizzle-orm'
import type { integrations } from '@seiton/db'
import { usePermission } from '@/components/auth/permission-provider'
import type { GitHubAppInfo, GCPIntegrationInfo } from '../page'

type Integration = InferSelectModel<typeof integrations>

export function IntegrationCard({
  integration,
  gitHubAppInfo,
  gcpInfo,
}: {
  integration: Integration
  gitHubAppInfo?: GitHubAppInfo | null
  gcpInfo?: GCPIntegrationInfo | null
}) {
  const router = useRouter()
  const { can } = usePermission()
  const [isDeleting, setIsDeleting] = useState(false)
  const [isScanning, setIsScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)

  const isGitHub = integration.type === 'github'
  const canScan = can('integration', 'trigger_scan')
  const canDelete = can('integration', 'delete')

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
          {canScan && (
            <button
              onClick={handleScan}
              disabled={isScanning || isDeleting}
              className="px-3 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
            >
              {isScanning ? 'スキャン中...' : 'スキャン実行'}
            </button>
          )}
          {canDelete && !isGitHub && (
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
      {isGitHub && gitHubAppInfo && (
        <div className="flex items-center gap-4 text-xs text-muted-foreground pt-1">
          <span>
            Organization:{' '}
            <a
              href={`https://github.com/${gitHubAppInfo.orgName}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-600 hover:underline"
            >
              {gitHubAppInfo.orgName}
            </a>
          </span>
          <span>
            App:{' '}
            <a
              href={`https://github.com/apps/${gitHubAppInfo.appSlug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-600 hover:underline"
            >
              {gitHubAppInfo.appName}
            </a>
          </span>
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
            <span>Service Account: <span className="font-mono">{gcpInfo.serviceAccountEmail}</span></span>
          )}
        </div>
      )}
      {scanError && (
        <p className="text-xs text-red-600">{scanError}</p>
      )}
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
