'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { IntegrationIcon } from '@/components/icons'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'
import type { OnePasswordIntegrationInfo } from '../../integration-info'
import { LastScanStatus, type LatestScanLogInfo } from '../../components/last-scan-status'
import { OnePasswordSyncTargetsDialog } from '../../components/onepassword-sync-targets-dialog'
import { useIntegrationScan } from '../../components/use-integration-scan'

export type IntegrationHeaderIntegration = {
  id: string
  type: string
  status: string
  displayName: string
  updatedAt: string
  lastScannedAt: string | null
}

/**
 * 詳細ページのヘッダー。名前・種別・最終スキャンと、日常操作（スキャン実行、
 * 1Password の同期対象の管理）だけを置く。設定・切断は概要タブ側
 */
export function IntegrationHeader({
  integration,
  latestScanLog,
  onePasswordInfo,
  onePasswordPendingCount,
  canScan,
  canUpdate,
  canViewScanLogs,
}: {
  integration: IntegrationHeaderIntegration
  latestScanLog: LatestScanLogInfo | null
  onePasswordInfo?: OnePasswordIntegrationInfo | null
  /** 1Password のみ: 未承認の同期候補（pending）の件数。ボタンのバッジに表示する */
  onePasswordPendingCount?: number
  canScan: boolean
  canUpdate: boolean
  canViewScanLogs: boolean
}) {
  const router = useRouter()
  const [showSyncTargetsDialog, setShowSyncTargetsDialog] = useState(false)
  const { isScanning, scanError, startScan } = useIntegrationScan({
    integrationId: integration.id,
    updatedAt: integration.updatedAt,
    lastScannedAt: integration.lastScannedAt,
  })

  const isDisconnected = integration.status === 'disconnected'

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex items-center gap-3 min-w-0 grow basis-72">
          <IntegrationIcon type={integration.type} className="w-8 h-8 shrink-0" muted={isDisconnected} />
          <div className="min-w-0">
            <h2 className="text-2xl font-bold break-words leading-tight">{integration.displayName}</h2>
            <p className="text-xs text-muted-foreground">
              {INTEGRATION_TYPE_LABELS[integration.type] ?? integration.type}
              {isDisconnected && <span className="ml-2 text-gray-500">切断済み</span>}
            </p>
            <LastScanStatus
              integrationId={integration.id}
              lastScannedAt={integration.lastScannedAt}
              latestScanLog={latestScanLog}
              canViewScanLogs={canViewScanLogs}
            />
          </div>
        </div>
        {!isDisconnected && (
          <div className="flex flex-wrap items-center gap-2">
            {canUpdate && integration.type === 'onepassword' && (
              <button
                onClick={() => setShowSyncTargetsDialog(true)}
                className="px-3 py-1.5 text-xs whitespace-nowrap rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
              >
                同期対象を管理
                {(onePasswordPendingCount ?? 0) > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.5 text-xs rounded-full bg-blue-100 text-blue-700">
                    {onePasswordPendingCount}
                  </span>
                )}
              </button>
            )}
            {canScan && (
              <button
                onClick={startScan}
                disabled={isScanning}
                className="px-3 py-1.5 text-xs whitespace-nowrap rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {isScanning ? 'スキャン中...' : 'スキャン実行'}
              </button>
            )}
          </div>
        )}
      </div>
      {scanError && (
        <p className="text-xs text-red-600">{scanError}</p>
      )}

      {integration.type === 'onepassword' && (
        <OnePasswordSyncTargetsDialog
          open={showSyncTargetsDialog}
          onClose={() => setShowSyncTargetsDialog(false)}
          integrationId={integration.id}
          currentSyncTag={onePasswordInfo?.syncTag ?? null}
          currentAccountUrl={onePasswordInfo?.accountUrl ?? null}
          onSaved={() => router.refresh()}
        />
      )}
    </div>
  )
}
