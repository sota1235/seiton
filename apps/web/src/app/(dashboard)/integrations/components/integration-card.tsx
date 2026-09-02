'use client'

import { useRouter } from 'next/navigation'
import NextLink from 'next/link'
import { useEffect, useRef, useState } from 'react'
import type { InferSelectModel } from 'drizzle-orm'
import type { integrations } from '@seiton/db'
import { usePermission } from '@/components/auth/permission-provider'
import { Dialog } from '@/components/dialog'
import { IntegrationIcon } from '@/components/icons'
import { DocsLink } from '@/components/docs-link'
import { cloudflareDashboardUrl } from '@seiton/shared'
import type { AWSIntegrationInfo, CloudflareIntegrationInfo, GCPIntegrationInfo, GitHubIntegrationInfo, OnePasswordIntegrationInfo } from '../integration-info'
import {
  SCAN_LOG_STATUS_LABELS,
  resolveScanLogDisplayStatus,
} from '@/components/scan-log-status-badge'
import { formatDateTime } from '@/lib/utils'
import { AWSConfigDialog } from './aws-config-dialog'
import { CredentialDialog } from './credential-dialog'
import { OnePasswordSyncTargetsDialog } from './onepassword-sync-targets-dialog'
import { RenameIntegrationDialog } from './rename-integration-dialog'

type Integration = InferSelectModel<typeof integrations>

/** カードに表示する最新スキャンの要約（integrations ページが scan_logs から取得する） */
export type LatestScanLogInfo = {
  status: string
  startedAt: string
}

export function IntegrationCard({
  integration,
  gcpInfo,
  gitHubInfo,
  cloudflareInfo,
  awsInfo,
  onePasswordInfo,
  onePasswordPendingCount,
  hasCredential,
  managedCredentialId,
  latestScanLog,
}: {
  integration: Integration
  gcpInfo?: GCPIntegrationInfo | null
  gitHubInfo?: GitHubIntegrationInfo | null
  cloudflareInfo?: CloudflareIntegrationInfo | null
  awsInfo?: AWSIntegrationInfo | null
  onePasswordInfo?: OnePasswordIntegrationInfo | null
  /** 1Password のみ: 未承認の同期候補（pending）の件数。カードのバッジに表示する */
  onePasswordPendingCount?: number
  hasCredential?: boolean
  /** 預けた認証情報を表すセルフインベントリの管理 Credential ID（インベントリで見るリンク用） */
  managedCredentialId?: string | null
  latestScanLog?: LatestScanLogInfo | null
}) {
  const router = useRouter()
  const { can } = usePermission()
  const [isDeleting, setIsDeleting] = useState(false)
  const [isScanning, setIsScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [showCredentialDialog, setShowCredentialDialog] = useState(false)
  const [showRenameDialog, setShowRenameDialog] = useState(false)
  const [showAWSConfigDialog, setShowAWSConfigDialog] = useState(false)
  const [showSyncTargetsDialog, setShowSyncTargetsDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)

  const canScan = can('integration', 'trigger_scan')
  const canDelete = can('integration', 'delete')
  const canUpdate = can('integration', 'update')
  const canViewScanLogs = can('integration', 'view_scan_logs')

  // AWS は AssumeRole ベースでキーを預からないため、認証情報の設定・状態表示を持たない
  const usesStoredCredential = integration.type !== 'aws'

  async function handleDelete(deleteAssociatedData: boolean) {
    setShowDeleteDialog(false)
    setIsDeleting(true)
    const params = deleteAssociatedData ? '?deleteAssociatedData=true' : ''
    await fetch(`/api/integrations/${integration.id}${params}`, { method: 'DELETE' })
    router.refresh()
    setIsDeleting(false)
  }

  // スキャン開始時点のインテグレーション状態のスナップショット。
  // スキャンは worker が非同期に実行するため、完了（updatedAt の変化）を
  // API のポーリングで検知する
  const scanSnapshotRef = useRef<{
    updatedAtMs: number
    lastScannedAtMs: number | null
    startedAtMs: number
  } | null>(null)

  async function handleScan() {
    setIsScanning(true)
    setScanError(null)
    const res = await fetch(`/api/integrations/${integration.id}/scan`, { method: 'POST' })
    if (res.status === 202) {
      scanSnapshotRef.current = {
        updatedAtMs: new Date(integration.updatedAt).getTime(),
        lastScannedAtMs: integration.lastScannedAt
          ? new Date(integration.lastScannedAt).getTime()
          : null,
        startedAtMs: Date.now(),
      }
    } else {
      const data = await res.json() as { error?: string }
      setScanError(data.error ?? 'スキャンの開始に失敗しました')
      setIsScanning(false)
    }
    router.refresh()
  }

  // スキャン完了の検知: 成功・失敗いずれも integrations.updatedAt が更新される。
  // 成功時は lastScannedAt も更新されるため、変わっていなければ失敗と判定する
  async function checkScanCompletion() {
    const snapshot = scanSnapshotRef.current
    if (!snapshot) return
    // ジョブのリトライ分を含めても終わっているはずの時間を過ぎたら打ち切る
    if (Date.now() - snapshot.startedAtMs > 30 * 60 * 1000) {
      scanSnapshotRef.current = null
      setIsScanning(false)
      setScanError('スキャンの完了を確認できませんでした。ページを再読み込みしてください')
      return
    }
    const res = await fetch('/api/integrations')
    if (!res.ok) return
    const data = await res.json() as {
      integrations: Array<{
        id: string
        updatedAt: string
        lastScannedAt: string | null
        lastError: string | null
      }>
    }
    const current = data.integrations.find((item) => item.id === integration.id)
    if (!current) return
    if (new Date(current.updatedAt).getTime() === snapshot.updatedAtMs) return
    scanSnapshotRef.current = null
    setIsScanning(false)
    const scannedAtMs = current.lastScannedAt ? new Date(current.lastScannedAt).getTime() : null
    if (scannedAtMs === snapshot.lastScannedAtMs) {
      setScanError(current.lastError ?? 'スキャンに失敗しました')
    }
    router.refresh()
  }

  // スキャン進行中は完了をポーリングで監視する
  useEffect(() => {
    if (!isScanning || !scanSnapshotRef.current) return
    const timer = setInterval(() => {
      void checkScanCompletion()
    }, 3000)
    return () => clearInterval(timer)
    // checkScanCompletion は毎レンダー再生成されるため依存に含めない（isScanning の変化でのみ張り替える）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isScanning])

  return (
    <div className="p-4 border rounded-lg bg-white space-y-2" data-testid="integration-card">
      {/* 名前とボタン群が 1 行に収まらないときは、ボタン群を名前の下に折り返す。
          ボタンは折り返せない（whitespace-nowrap）ため、横並びを強制すると名前側が
          押し潰されて 1 文字ずつ改行されてしまう（ボタン数の多い 1Password で顕在化）。
          名前側に最低幅（basis-72）を確保し、それを下回る場合は行を分ける */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex items-center gap-3 min-w-0 grow basis-72">
          <StatusBadge status={integration.status} />
          <IntegrationIcon
            type={integration.type}
            className="w-6 h-6"
            muted={integration.status === 'disconnected'}
          />
          <div className="min-w-0">
            <p className="text-sm font-medium break-words">{integration.displayName}</p>
            <LastScanStatus
              integration={integration}
              latestScanLog={latestScanLog ?? null}
              canViewScanLogs={canViewScanLogs}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canUpdate && (
            <button
              onClick={() => setShowRenameDialog(true)}
              disabled={isDeleting}
              className="px-3 py-1.5 text-xs whitespace-nowrap rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              名称を変更
            </button>
          )}
          {canUpdate && !usesStoredCredential && (
            <button
              onClick={() => setShowAWSConfigDialog(true)}
              className="px-3 py-1.5 text-xs whitespace-nowrap rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              接続設定を編集
            </button>
          )}
          {canUpdate && integration.type === 'onepassword' && (
            <button
              onClick={() => setShowSyncTargetsDialog(true)}
              className="relative px-3 py-1.5 text-xs whitespace-nowrap rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              同期対象を管理
              {(onePasswordPendingCount ?? 0) > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 text-xs rounded-full bg-blue-100 text-blue-700">
                  {onePasswordPendingCount}
                </span>
              )}
            </button>
          )}
          {canUpdate && usesStoredCredential && (
            <button
              onClick={() => setShowCredentialDialog(true)}
              className="px-3 py-1.5 text-xs whitespace-nowrap rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              {hasCredential ? '認証情報を更新' : '認証情報を設定'}
            </button>
          )}
          {canViewScanLogs && (
            <NextLink
              href={`/integrations/${integration.id}/scan-logs`}
              className="px-3 py-1.5 text-xs whitespace-nowrap rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
            >
              スキャン履歴
            </NextLink>
          )}
          {canScan && (
            <button
              onClick={handleScan}
              disabled={isScanning || isDeleting}
              className="px-3 py-1.5 text-xs whitespace-nowrap rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
            >
              {isScanning ? 'スキャン中...' : 'スキャン実行'}
            </button>
          )}
          {canDelete && (
            <button
              onClick={() => setShowDeleteDialog(true)}
              disabled={isDeleting || isScanning}
              className="px-3 py-1.5 text-xs whitespace-nowrap rounded-md border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
            >
              {isDeleting ? '切断中...' : '切断'}
            </button>
          )}
        </div>
      </div>
      {/* Credential 状態表示 */}
      <div className="flex items-center gap-2 text-xs">
        {!usesStoredCredential ? (
          <span className="text-green-600">IAM ロール連携（認証キーの預かりなし）</span>
        ) : hasCredential ? (
          <span className="text-green-600">認証情報設定済み</span>
        ) : (
          <span className="text-amber-600">認証情報未設定</span>
        )}
        {managedCredentialId && (
          <NextLink
            href={`/inventory/credentials/${managedCredentialId}`}
            className="text-blue-600 hover:underline"
          >
            インベントリで見る
          </NextLink>
        )}
      </div>
      {integration.type === 'github' && gitHubInfo && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-1">
          {gitHubInfo.appId && (
            <span>App ID: <span className="font-mono">{gitHubInfo.appId}</span></span>
          )}
          {gitHubInfo.installationId && (
            <span>Installation ID: <span className="font-mono">{gitHubInfo.installationId}</span></span>
          )}
        </div>
      )}
      {integration.type === 'gcp' && gcpInfo && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-1">
          {/* 切断手順が方式で異なるため明示する（docs/integrations/disconnect.md から参照される）。
              方式表示の導入前に保存された接続では出ない（認証情報の保存し直しで表示される） */}
          {gcpInfo.authMethod && (
            <span>
              認証方式: {gcpInfo.authMethod === 'impersonation' ? 'キーレス' : 'サービスアカウントキー'}
            </span>
          )}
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
            <span className="min-w-0 break-all">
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
      {integration.type === 'cloudflare' && cloudflareInfo && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-1">
          <span>
            Account ID:{' '}
            <a
              href={cloudflareDashboardUrl(cloudflareInfo.accountId)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-blue-600 hover:underline"
            >
              {cloudflareInfo.accountId}
            </a>
          </span>
        </div>
      )}
      {integration.type === 'onepassword' && onePasswordInfo && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-1">
          {onePasswordInfo.syncTag && (
            <span>同期タグ: <span className="font-mono">{onePasswordInfo.syncTag}</span></span>
          )}
          {onePasswordInfo.accountUrl && (
            <span className="min-w-0 break-all">
              アカウント URL:{' '}
              <a
                href={onePasswordInfo.accountUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-blue-600 hover:underline"
              >
                {onePasswordInfo.accountUrl}
              </a>
            </span>
          )}
        </div>
      )}
      {integration.type === 'aws' && awsInfo && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-1">
          {awsInfo.roleArn && (
            <span className="min-w-0 break-all">Role ARN: <span className="font-mono">{awsInfo.roleArn}</span></span>
          )}
          {awsInfo.region && (
            <span>Region: <span className="font-mono">{awsInfo.region}</span></span>
          )}
        </div>
      )}
      {scanError && (
        <p className="text-xs text-red-600">{scanError}</p>
      )}

      <RenameIntegrationDialog
        open={showRenameDialog}
        onClose={() => setShowRenameDialog(false)}
        integrationId={integration.id}
        currentDisplayName={integration.displayName}
        onRenamed={() => router.refresh()}
      />

      <AWSConfigDialog
        open={showAWSConfigDialog}
        onClose={() => setShowAWSConfigDialog(false)}
        integrationId={integration.id}
        currentRoleArn={awsInfo?.roleArn ?? null}
        currentRegion={awsInfo?.region ?? null}
        onSaved={() => router.refresh()}
      />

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

      <CredentialDialog
        open={showCredentialDialog}
        onClose={() => setShowCredentialDialog(false)}
        integrationId={integration.id}
        integrationType={integration.type}
        hasExistingCredential={hasCredential ?? false}
        onSaved={() => router.refresh()}
      />

      <DeleteIntegrationDialog
        open={showDeleteDialog}
        onClose={() => setShowDeleteDialog(false)}
        integrationName={integration.displayName}
        onConfirm={handleDelete}
      />
    </div>
  )
}

function LastScanStatus({
  integration,
  latestScanLog,
  canViewScanLogs,
}: {
  integration: Integration
  latestScanLog: LatestScanLogInfo | null
  canViewScanLogs: boolean
}) {
  // lastScannedAt は「データが最後に更新された（完走した）スキャン」の日時
  const lastScannedText = integration.lastScannedAt
    ? `最終スキャン: ${formatDateTime(integration.lastScannedAt)}`
    : '未スキャン'

  if (!latestScanLog) {
    return (
      <p className="text-xs text-muted-foreground" suppressHydrationWarning>
        {lastScannedText}
      </p>
    )
  }

  const display = resolveScanLogDisplayStatus(latestScanLog.status, latestScanLog.startedAt)
  const scanLogsHref = `/integrations/${integration.id}/scan-logs`

  // 最新の実行が完走している場合、lastScannedAt はその実行を指すため 1 行にまとめる。
  // 一部失敗のときは admin をスキャン履歴（原因の確認先）へ誘導する
  if (display === 'success' || display === 'partial') {
    const text = `最終スキャン: ${formatDateTime(latestScanLog.startedAt)}（${SCAN_LOG_STATUS_LABELS[display]}）`
    if (canViewScanLogs && display === 'partial') {
      return (
        <NextLink href={scanLogsHref} className="text-xs text-amber-600 hover:underline" suppressHydrationWarning>
          {text}
        </NextLink>
      )
    }
    return (
      <p className="text-xs text-muted-foreground" suppressHydrationWarning>
        {text}
      </p>
    )
  }

  // 失敗・実行中・中断: データの鮮度（最終スキャン）を残したまま最新の実行の状態を併記する
  const attemptText = `最新の実行: ${formatDateTime(latestScanLog.startedAt)}（${SCAN_LOG_STATUS_LABELS[display]}）`
  return (
    <p className="text-xs text-muted-foreground" suppressHydrationWarning>
      {lastScannedText}
      {' ・ '}
      {canViewScanLogs && display === 'failed' ? (
        <NextLink href={scanLogsHref} className="text-red-600 hover:underline">
          {attemptText}
        </NextLink>
      ) : (
        <span className={display === 'failed' ? 'text-red-600' : ''}>{attemptText}</span>
      )}
    </p>
  )
}

function DeleteIntegrationDialog({
  open,
  onClose,
  integrationName,
  onConfirm,
}: {
  open: boolean
  onClose: () => void
  integrationName: string
  onConfirm: (deleteAssociatedData: boolean) => void
}) {
  const [deleteAssociatedData, setDeleteAssociatedData] = useState(false)

  return (
    <Dialog open={open} onClose={onClose} title="インテグレーションの切断" className="max-w-md p-0">

      <div className="p-5 space-y-4">
        <p className="text-sm text-gray-700">
          「{integrationName}」の接続を切断しますか？
        </p>

        <p className="text-xs text-gray-500">
          スキャンで検出した Location / Credential と、seiton が預かっていた認証情報の
          インベントリ記録は残ります（seiton への格納を表す Location は解消されます）。
          残った記録は「切断済み連携由来」の要対応として表示され、掃除やアーカイブの
          判断はあとから行えます。連携先サービス側のキーの失効を忘れずに行ってください。
        </p>

        <DocsLink slug="integrations/disconnect" label="連携先でのキー失効手順を見る" />

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={deleteAssociatedData}
            onChange={(e) => setDeleteAssociatedData(e.target.checked)}
            className="mt-0.5 rounded border-gray-300"
          />
          <span className="text-xs text-gray-600">
            スキャンで検出された Location / Credential も削除する
          </span>
        </label>

        {deleteAssociatedData && (
          <p className="text-xs text-amber-600">
            このインテグレーション経由で検出された NHI データと、自動登録された認証情報の
            Credential がすべて削除されます。この操作は取り消せません。
          </p>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 px-5 py-4 border-t">
        <button
          onClick={() => { setDeleteAssociatedData(false); onClose() }}
          className="px-4 py-1.5 text-xs rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
        >
          キャンセル
        </button>
        <button
          onClick={() => { const val = deleteAssociatedData; setDeleteAssociatedData(false); onConfirm(val) }}
          className="px-4 py-1.5 text-xs rounded-md border border-red-200 text-red-600 hover:bg-red-50 transition-colors"
        >
          切断する
        </button>
      </div>
    </Dialog>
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
