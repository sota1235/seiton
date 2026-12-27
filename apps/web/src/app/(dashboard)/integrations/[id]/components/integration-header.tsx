'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { isScannableIntegrationType } from '@seiton/shared'
import { IntegrationIcon } from '@/components/icons'
import { ErrorBanner } from '@/components/error-banner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'
import type { OnePasswordIntegrationInfo } from '../../integration-info'
import { LastScanStatus, type LatestScanLogInfo } from '../../components/last-scan-status'
import { OnePasswordSyncTargetsDialog } from '../../components/onepassword-sync-targets-dialog'
import { useIntegrationScanContext } from './integration-scan-provider'

export type IntegrationHeaderIntegration = {
  id: string
  type: string
  status: string
  displayName: string
  lastScannedAt: string | null
}

/**
 * 詳細ページのヘッダー。名前・種別・最終スキャンと、日常操作（スキャン実行、
 * 1Password の同期対象の管理）だけを置く。設定・切断は概要タブ側。
 * スキャンの進行状態は IntegrationScanProvider（layout）で共有する
 */
export function IntegrationHeader({
  integration,
  latestScanLog,
  onePasswordInfo,
  onePasswordPendingCount = 0,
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
  const { isScanning, scanError, startScan } = useIntegrationScanContext()

  const isDisconnected = integration.status === 'disconnected'
  const showSyncTargets = canUpdate && integration.type === 'onepassword'

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex items-center gap-3 min-w-0 grow basis-72">
          <IntegrationIcon type={integration.type} className="w-8 h-8 shrink-0" muted={isDisconnected} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 text-2xl font-bold leading-tight [overflow-wrap:anywhere]">
                {integration.displayName}
              </h2>
              {isDisconnected && <Badge>切断済み</Badge>}
            </div>
            <p className="text-xs text-muted-foreground">
              {INTEGRATION_TYPE_LABELS[integration.type] ?? integration.type}
            </p>
            {isScannableIntegrationType(integration.type) && (
              <LastScanStatus
                integrationId={integration.id}
                lastScannedAt={integration.lastScannedAt}
                latestScanLog={latestScanLog}
                canViewScanLogs={canViewScanLogs}
              />
            )}
          </div>
        </div>
        {!isDisconnected && (
          <div className="flex flex-wrap items-center gap-2">
            {showSyncTargets && (
              <Button onClick={() => setShowSyncTargetsDialog(true)}>
                同期対象を管理する
                {onePasswordPendingCount > 0 && <Badge tone="warning">{onePasswordPendingCount}</Badge>}
              </Button>
            )}
            {canScan && (
              <Button variant="primary" onClick={startScan} busy={isScanning} busyLabel="スキャン中...">
                スキャン実行
              </Button>
            )}
          </div>
        )}
      </div>
      {scanError && <ErrorBanner message={scanError} />}

      {showSyncTargets && (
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
