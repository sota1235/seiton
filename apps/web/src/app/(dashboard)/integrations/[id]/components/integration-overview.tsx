'use client'

import { useRouter } from 'next/navigation'
import NextLink from 'next/link'
import { useState } from 'react'
import { cloudflareDashboardUrl } from '@seiton/shared'
import { DocsLink } from '@/components/docs-link'
import type { IntegrationInfoBundle } from '../../integration-info'
import { gcpAuthMethodLabel, usesStoredCredential } from '../../integration-summary'
import { AWSConfigDialog } from '../../components/aws-config-dialog'
import { CredentialDialog } from '../../components/credential-dialog'
import { RenameIntegrationDialog } from '../../components/rename-integration-dialog'
import { DeleteIntegrationDialog } from './delete-integration-dialog'
import { useIntegrationScanContext } from './integration-scan-provider'

export type IntegrationOverviewIntegration = {
  id: string
  type: string
  status: string
  displayName: string
  lastError: string | null
}

/**
 * 概要タブ。接続設定（表示名・認証情報・種別ごとの接続先）を項目ごとに並べ、
 * 変更操作はその項目の右端に置く。切断は独立したセクションにして日常操作から離す
 */
export function IntegrationOverview({
  integration,
  info,
  hasCredential,
  managedCredentialId,
  awsExternalId,
  canUpdate,
  canDelete,
}: {
  integration: IntegrationOverviewIntegration
  info: IntegrationInfoBundle
  hasCredential: boolean
  /** 預けた認証情報を表すセルフインベントリの管理 Credential ID（インベントリで見るリンク用） */
  managedCredentialId: string | null
  /** この組織の AWS 外部 ID（サーバがセッションの組織から導出した値）。AWS 以外では null */
  awsExternalId: string | null
  canUpdate: boolean
  canDelete: boolean
}) {
  const router = useRouter()
  const [showRenameDialog, setShowRenameDialog] = useState(false)
  const [showCredentialDialog, setShowCredentialDialog] = useState(false)
  const [showAWSConfigDialog, setShowAWSConfigDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  // スキャン中の切断は防ぐ（worker が書き込み中の接続を消してしまう）
  const { isScanning } = useIntegrationScanContext()

  const isDisconnected = integration.status === 'disconnected'
  const storesCredential = usesStoredCredential(integration.type)
  const canEdit = canUpdate && !isDisconnected

  async function handleDelete(deleteAssociatedData: boolean) {
    setShowDeleteDialog(false)
    setIsDeleting(true)
    setDeleteError(null)
    const params = deleteAssociatedData ? '?deleteAssociatedData=true' : ''
    try {
      const res = await fetch(`/api/integrations/${integration.id}${params}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        setDeleteError(data.error ?? '切断に失敗しました')
        setIsDeleting(false)
        return
      }
    } catch {
      setDeleteError('切断に失敗しました。ネットワーク接続を確認してください')
      setIsDeleting(false)
      return
    }
    // 一覧は動的レンダリングのため遷移時に再取得される（切断した行は出ない）
    router.push('/integrations')
  }

  const { gitHubInfo, gcpInfo, cloudflareInfo, awsInfo, onePasswordInfo } = info

  return (
    <div className="space-y-6">
      {isDisconnected && (
        <p className="text-xs text-gray-600 border rounded-md bg-gray-50 px-4 py-3">
          このインテグレーションは切断済みです。スキャン履歴は接続の記録として参照できます。
        </p>
      )}
      {integration.status === 'error' && integration.lastError && (
        <p className="text-xs text-red-600 border border-red-200 rounded-md bg-red-50 px-4 py-3 break-words">
          直近のスキャンでエラーが発生しました: {integration.lastError}
        </p>
      )}

      <Section
        title="接続設定"
        testId="integration-settings-section"
        footer={integration.type === 'onepassword' && canEdit
          ? '同期タグ・アカウント URL は「同期対象を管理」の接続設定から変更できます。'
          : null}
      >
        <Row label="表示名" action={canEdit && <RowButton onClick={() => setShowRenameDialog(true)}>変更</RowButton>}>
          {integration.displayName}
        </Row>

        <Row
          label="認証情報"
          action={canEdit && storesCredential && (
            <RowButton onClick={() => setShowCredentialDialog(true)}>
              {hasCredential ? '更新' : '設定'}
            </RowButton>
          )}
        >
          {!storesCredential ? (
            <span className="text-green-600">IAM ロール連携（認証キーの預かりなし）</span>
          ) : isDisconnected ? (
            <span className="text-gray-500">切断時に破棄済み</span>
          ) : hasCredential ? (
            <span className="text-green-600">認証情報設定済み</span>
          ) : (
            <span className="text-amber-600">認証情報未設定</span>
          )}
          {managedCredentialId && (
            <>
              {' ・ '}
              <NextLink href={`/inventory/credentials/${managedCredentialId}`} className="text-blue-600 hover:underline">
                インベントリで見る
              </NextLink>
            </>
          )}
        </Row>

        {integration.type === 'github' && gitHubInfo && (
          <>
            {gitHubInfo.appId && <Row label="App ID"><Mono>{gitHubInfo.appId}</Mono></Row>}
            {gitHubInfo.installationId && <Row label="Installation ID"><Mono>{gitHubInfo.installationId}</Mono></Row>}
          </>
        )}

        {integration.type === 'gcp' && gcpInfo && (
          <>
            {/* 切断手順が方式で異なるため明示する（docs/integrations/disconnect.md から参照される）。
                方式表示の導入前に保存された接続では出ない（認証情報の保存し直しで表示される） */}
            {gcpAuthMethodLabel(gcpInfo.authMethod) && (
              <Row label="認証方式">{gcpAuthMethodLabel(gcpInfo.authMethod)}</Row>
            )}
            {gcpInfo.organizationId && (
              <Row label="Organization">
                {gcpInfo.organizationDisplayName
                  ? <>{gcpInfo.organizationDisplayName} <Mono>(ID: {gcpInfo.organizationId})</Mono></>
                  : <Mono>{gcpInfo.organizationId}</Mono>}
              </Row>
            )}
            {gcpInfo.projectId && <Row label="Project ID"><Mono>{gcpInfo.projectId}</Mono></Row>}
            {gcpInfo.serviceAccountEmail && (
              <Row label="Service Account">
                {gcpInfo.serviceAccountUniqueId && gcpInfo.projectId ? (
                  <a
                    href={`https://console.cloud.google.com/iam-admin/serviceaccounts/details/${gcpInfo.serviceAccountUniqueId}?project=${gcpInfo.projectId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-blue-600 hover:underline break-all"
                  >
                    {gcpInfo.serviceAccountEmail}
                  </a>
                ) : (
                  <Mono>{gcpInfo.serviceAccountEmail}</Mono>
                )}
              </Row>
            )}
          </>
        )}

        {integration.type === 'cloudflare' && cloudflareInfo && (
          <Row label="Account ID">
            <a
              href={cloudflareDashboardUrl(cloudflareInfo.accountId)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-blue-600 hover:underline break-all"
            >
              {cloudflareInfo.accountId}
            </a>
          </Row>
        )}

        {integration.type === 'aws' && (
          <>
            <Row
              label="IAM ロール ARN"
              action={canEdit && <RowButton onClick={() => setShowAWSConfigDialog(true)}>接続設定を編集</RowButton>}
            >
              {awsInfo?.roleArn ? <Mono>{awsInfo.roleArn}</Mono> : <Unset />}
            </Row>
            <Row label="リージョン">{awsInfo?.region ? <Mono>{awsInfo.region}</Mono> : <Unset />}</Row>
            {awsExternalId && (
              <Row label="外部 ID">
                <Mono>{awsExternalId}</Mono>
              </Row>
            )}
          </>
        )}

        {integration.type === 'onepassword' && (
          <>
            <Row label="同期タグ">{onePasswordInfo?.syncTag ? <Mono>{onePasswordInfo.syncTag}</Mono> : <Unset />}</Row>
            <Row label="アカウント URL">
              {onePasswordInfo?.accountUrl ? (
                <a
                  href={onePasswordInfo.accountUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-blue-600 hover:underline break-all"
                >
                  {onePasswordInfo.accountUrl}
                </a>
              ) : <Unset />}
            </Row>
          </>
        )}
      </Section>

      {canDelete && !isDisconnected && (
        <Section title="切断" testId="integration-disconnect-section" danger>
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-gray-600 max-w-prose space-y-1">
              <p>
                接続を切断し、seiton が預かっていた認証情報を破棄します。
                スキャンで検出した Location / Credential は残り、「切断済み連携由来」の要対応として表示されます。
              </p>
              <DocsLink slug="integrations/disconnect" label="連携先でのキー失効手順を見る" />
              {deleteError && <p className="text-red-600">{deleteError}</p>}
            </div>
            <span title={isScanning ? 'スキャンの完了後に切断できます' : undefined}>
              <button
                onClick={() => setShowDeleteDialog(true)}
                disabled={isDeleting || isScanning}
                className="px-3 py-1.5 text-xs whitespace-nowrap rounded-md border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
              >
                {isDeleting ? '切断中...' : '切断'}
              </button>
            </span>
          </div>
        </Section>
      )}

      <RenameIntegrationDialog
        open={showRenameDialog}
        onClose={() => setShowRenameDialog(false)}
        integrationId={integration.id}
        currentDisplayName={integration.displayName}
        onRenamed={() => router.refresh()}
      />

      {awsExternalId && (
        <AWSConfigDialog
          open={showAWSConfigDialog}
          onClose={() => setShowAWSConfigDialog(false)}
          integrationId={integration.id}
          currentRoleArn={awsInfo?.roleArn ?? null}
          currentRegion={awsInfo?.region ?? null}
          externalId={awsExternalId}
          onSaved={() => router.refresh()}
        />
      )}

      <CredentialDialog
        open={showCredentialDialog}
        onClose={() => setShowCredentialDialog(false)}
        integrationId={integration.id}
        integrationType={integration.type}
        hasExistingCredential={hasCredential}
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

function Section({
  title,
  testId,
  danger = false,
  footer,
  children,
}: {
  title: string
  testId: string
  danger?: boolean
  /** 項目の下に添える補足（項目の一部ではないため dl の外に出す） */
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className={`border rounded-lg bg-white ${danger ? 'border-red-200' : ''}`} data-testid={testId}>
      <h3 className={`px-4 py-2 text-sm font-semibold border-b ${danger ? 'text-red-600 border-red-200' : ''}`}>
        {title}
      </h3>
      {danger ? children : <dl className="divide-y">{children}</dl>}
      {footer && (
        <p className="px-4 py-2 text-xs text-muted-foreground border-t">{footer}</p>
      )}
    </section>
  )
}

/** 項目名・値・操作の 3 列。値が長い（ARN・メールアドレス等）場合は折り返す */
function Row({
  label,
  action,
  children,
}: {
  label: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-[9rem_1fr_auto] gap-x-4 gap-y-1 items-center px-4 py-2.5 text-xs"
      data-testid="integration-setting-row"
    >
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-all text-gray-800">{children}</dd>
      <dd className="sm:justify-self-end">{action || null}</dd>
    </div>
  )
}

function RowButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="px-3 py-1 text-xs whitespace-nowrap rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
    >
      {children}
    </button>
  )
}

function Mono({ children }: { children: React.ReactNode }) {
  return <span className="font-mono">{children}</span>
}

function Unset() {
  return <span className="text-gray-400">未設定</span>
}
