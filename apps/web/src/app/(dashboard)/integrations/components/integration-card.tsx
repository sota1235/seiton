'use client'

import { useRouter } from 'next/navigation'
import NextLink from 'next/link'
import { useState } from 'react'
import type { InferSelectModel } from 'drizzle-orm'
import type { integrations } from '@seiton/db'
import { usePermission } from '@/components/auth/permission-provider'
import { Dialog } from '@/components/dialog'
import { DocsLink } from '@/components/docs-link'
import { cloudflareDashboardUrl } from '@seiton/shared'
import type { AWSIntegrationInfo, CloudflareIntegrationInfo, GCPIntegrationInfo, GitHubIntegrationInfo, OnePasswordIntegrationInfo } from '../integration-info'
import { AWSConfigDialog } from './aws-config-dialog'
import { CredentialDialog } from './credential-dialog'
import { OnePasswordSyncTargetsDialog } from './onepassword-sync-targets-dialog'
import { RenameIntegrationDialog } from './rename-integration-dialog'

type Integration = InferSelectModel<typeof integrations>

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
    <div className="p-4 border rounded-lg bg-white space-y-2" data-testid="integration-card">
      {/* 狭い画面ではボタン群を名前の下に折り返す（横並びのままだとボタンが潰れて 1 文字ずつ改行される） */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <StatusBadge status={integration.status} />
          <div className="min-w-0">
            <p className="text-sm font-medium break-words">{integration.displayName}</p>
            <p className="text-xs text-muted-foreground">
              {integration.lastScannedAt
                ? `最終スキャン: ${new Date(integration.lastScannedAt).toLocaleString('ja-JP')}`
                : '未スキャン'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:justify-end">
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
          seiton が預かっていた認証情報のインベントリ記録は残ります（seiton への格納を表す
          Location は解消されます）。連携先サービス側のキーの失効を忘れずに行ってください。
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
