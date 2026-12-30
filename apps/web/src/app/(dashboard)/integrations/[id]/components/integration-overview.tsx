'use client'

import { useRouter } from 'next/navigation'
import NextLink from 'next/link'
import { useState } from 'react'
import { AWS_ALL_REGIONS, ISSUE_INTEGRATION_TYPE, cloudflareDashboardUrl, formatIssueLabels, supportsOwnerLabels, type OwnerLabelKeys } from '@seiton/shared'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { ExternalLink } from '@/components/external-link'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { ISSUE_RULE_DEFAULT_LABEL } from '@/lib/issue-rules'
import type { IntegrationInfoBundle } from '../../integration-info'
import { integrationsPathOf } from '../../integrations-path'
import { gcpAuthMethodLabel, usesStoredCredential } from '../../integration-summary'
import { AWSConfigDialog } from '../../components/aws-config-dialog'
import { CredentialDialog } from '../../components/credential-dialog'
import { IssueLabelsDialog, type IssueRuleView } from '../../components/issue-labels-dialog'
import { IssueRepositoryDialog } from '../../components/issue-repository-dialog'
import { OwnerLabelsDialog } from '../../components/owner-labels-dialog'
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
  ownerLabelKeys,
  issueRules = [],
  awsExternalId,
  hasCredential,
  anthropicKeylessEnabled = false,
  managedCredentialId,
  canUpdate,
  canDelete,
}: {
  integration: IntegrationOverviewIntegration
  info: IntegrationInfoBundle
  /** オーナーチームと管理者を読み取るラベルのキー */
  ownerLabelKeys: OwnerLabelKeys
  /** 作成する Issue に付けるラベルの設定（GitHub Issues のみ） */
  issueRules?: IssueRuleView[]
  /** AWS のロールの信頼ポリシーに設定してもらう ExternalId */
  awsExternalId: string
  hasCredential: boolean
  /** 認証情報の更新で、Claude のキーレスを選べるようにするか */
  anthropicKeylessEnabled?: boolean
  /** 預けた認証情報を表すセルフインベントリの管理 Credential ID（インベントリで見るリンク用） */
  managedCredentialId: string | null
  canUpdate: boolean
  canDelete: boolean
}) {
  const router = useRouter()
  const [showRenameDialog, setShowRenameDialog] = useState(false)
  const [showCredentialDialog, setShowCredentialDialog] = useState(false)
  const [showAWSConfigDialog, setShowAWSConfigDialog] = useState(false)
  const [showRepositoryDialog, setShowRepositoryDialog] = useState(false)
  const [showIssueLabelsDialog, setShowIssueLabelsDialog] = useState(false)
  const [showOwnerLabelsDialog, setShowOwnerLabelsDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  // スキャン中の切断は防ぐ（worker が書き込み中の接続を消してしまう）
  const { isScanning } = useIntegrationScanContext()

  const isDisconnected = integration.status === 'disconnected'
  const storesCredential = usesStoredCredential(integration.type)
  const isIssueIntegration = integration.type === ISSUE_INTEGRATION_TYPE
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
    router.push(integrationsPathOf(integration.type))
  }

  const { gitHubInfo, gcpInfo, cloudflareInfo, awsInfo, onePasswordInfo, devinInfo, gitHubIssuesInfo, anthropicInfo } = info

  return (
    <div className="space-y-6">
      {isDisconnected && (
        <p className="rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground">
          このインテグレーションは切断済みです。{!isIssueIntegration && 'スキャン履歴は接続の記録として参照できます。'}
        </p>
      )}
      {integration.status === 'error' && integration.lastError && (
        <ErrorBanner
          message={`直近のスキャンでエラーが発生しました: ${integration.lastError}`}
          className="[overflow-wrap:anywhere]"
        />
      )}

      {isIssueIntegration && !isDisconnected && integration.lastError && (
        <ErrorBanner
          message={`Issue を同期できていません: ${integration.lastError}`}
          className="[overflow-wrap:anywhere]"
        />
      )}

      <Section title="接続設定" data-testid="integration-settings-section">
        <dl className="-mx-5 divide-y border-y last:-mb-5 last:border-b-0">
          <Row label="表示名" action={canEdit && <RowButton onClick={() => setShowRenameDialog(true)}>変更する</RowButton>}>
            {integration.displayName}
          </Row>

          <Row
            label="認証情報"
            action={canEdit && storesCredential && (
              <RowButton onClick={() => setShowCredentialDialog(true)}>
                {hasCredential ? '更新する' : '設定する'}
              </RowButton>
            )}
          >
            {!storesCredential ? (
              'IAM ロール連携（認証キーの預かりなし）'
            ) : isDisconnected ? (
              '切断時に破棄済み'
            ) : hasCredential ? (
              '設定済み'
            ) : (
              <span className="text-warning">未設定</span>
            )}
            {managedCredentialId && (
              <NextLink href={`/inventory/credentials/${managedCredentialId}`} className="ml-3 text-link hover:underline">
                インベントリで見る
              </NextLink>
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
                    <ExternalLink
                      href={`https://console.cloud.google.com/iam-admin/serviceaccounts/details/${gcpInfo.serviceAccountUniqueId}?project=${gcpInfo.projectId}`}
                      className="font-mono"
                    >
                      {gcpInfo.serviceAccountEmail}
                    </ExternalLink>
                  ) : (
                    <Mono>{gcpInfo.serviceAccountEmail}</Mono>
                  )}
                </Row>
              )}
            </>
          )}

          {integration.type === 'cloudflare' && cloudflareInfo && (
            <Row label="Account ID">
              <ExternalLink
                href={cloudflareDashboardUrl(cloudflareInfo.accountId)}
                className="font-mono"
              >
                {cloudflareInfo.accountId}
              </ExternalLink>
            </Row>
          )}

          {integration.type === 'anthropic' && anthropicInfo && (
            <>
              <Row label="認証方式">キーレス</Row>
              <Row label="Organization ID">
                {anthropicInfo.organizationId && <Mono>{anthropicInfo.organizationId}</Mono>}
              </Row>
              <Row label="ルール ID">
                {anthropicInfo.federationRuleId && <Mono>{anthropicInfo.federationRuleId}</Mono>}
              </Row>
              <Row label="Service Account">
                {anthropicInfo.serviceAccountEmail && <Mono>{anthropicInfo.serviceAccountEmail}</Mono>}
              </Row>
            </>
          )}

          {integration.type === 'devin' && devinInfo && (
            <Row label="スキャン範囲">
              {devinInfo.organizationId ? <Mono>{devinInfo.organizationId}</Mono> : 'Enterprise 全体'}
            </Row>
          )}

          {integration.type === 'aws' && (
            <>
              <Row
                label="IAM ロール ARN"
                action={canEdit && <RowButton onClick={() => setShowAWSConfigDialog(true)}>編集する</RowButton>}
              >
                {awsInfo?.roleArn ? <Mono>{awsInfo.roleArn}</Mono> : null}
              </Row>
              <Row label="リージョン">
                {awsInfo?.regions === AWS_ALL_REGIONS ? (
                  'すべてのリージョン'
                ) : awsInfo?.regions.length ? (
                  <Mono>{awsInfo.regions.join(', ')}</Mono>
                ) : null}
              </Row>
              <Row label="ExternalId"><Mono>{awsExternalId}</Mono></Row>
            </>
          )}

          {integration.type === 'onepassword' && (
            <>
              <Row label="同期タグ">{onePasswordInfo?.syncTag ? <Mono>{onePasswordInfo.syncTag}</Mono> : null}</Row>
              <Row label="アカウント URL">
                {onePasswordInfo?.accountUrl ? (
                  <ExternalLink
                    href={onePasswordInfo.accountUrl}
                    className="font-mono"
                  >
                    {onePasswordInfo.accountUrl}
                  </ExternalLink>
                ) : null}
              </Row>
            </>
          )}

          {isIssueIntegration && gitHubIssuesInfo && (
            <>
              <Row
                label="リポジトリ"
                action={canEdit && hasCredential && (
                  <RowButton onClick={() => setShowRepositoryDialog(true)}>変更する</RowButton>
                )}
              >
                {gitHubIssuesInfo.repository && (
                  <ExternalLink href={`https://github.com/${gitHubIssuesInfo.repository}`} className="font-mono">
                    {gitHubIssuesInfo.repository}
                  </ExternalLink>
                )}
              </Row>
              <Row label="App ID">{gitHubIssuesInfo.appId && <Mono>{gitHubIssuesInfo.appId}</Mono>}</Row>
              <Row label="Installation ID">
                {gitHubIssuesInfo.installationId && <Mono>{gitHubIssuesInfo.installationId}</Mono>}
              </Row>
            </>
          )}

          {supportsOwnerLabels(integration.type) && (
            <>
              <Row
                label="チームのラベル"
                action={canEdit && <RowButton onClick={() => setShowOwnerLabelsDialog(true)}>変更する</RowButton>}
              >
                {ownerLabelKeys.team && <Mono>{ownerLabelKeys.team}</Mono>}
              </Row>
              <Row label="管理者のラベル">{ownerLabelKeys.admin && <Mono>{ownerLabelKeys.admin}</Mono>}</Row>
            </>
          )}
        </dl>
        {integration.type === 'onepassword' && canEdit && (
          <p className="mt-4 text-xs text-muted-foreground">
            同期タグ・アカウント URL は「同期対象を管理する」の接続設定から変更できます。
          </p>
        )}
      </Section>

      {isIssueIntegration && (
        <Section
          title="Issue のラベル"
          data-testid="issue-labels-section"
          actions={canEdit && <RowButton onClick={() => setShowIssueLabelsDialog(true)}>変更する</RowButton>}
        >
          {issueRules.length > 0 ? (
            <dl className="-mx-5 -mb-5 divide-y border-t">
              {issueRules.map(({ team, labels }) => (
                <Row key={team?.id ?? 'default'} label={team?.name ?? ISSUE_RULE_DEFAULT_LABEL}>
                  <Mono>{formatIssueLabels(labels)}</Mono>
                </Row>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">
              {canEdit
                ? '作成する Issue に、オーナーチームごとのラベルを付けられます。'
                : '作成する Issue にラベルを付けません。'}
            </p>
          )}
        </Section>
      )}

      {canDelete && !isDisconnected && (
        <Section
          title="切断"
          data-testid="integration-disconnect-section"
          actions={
            <Button
              variant="danger"
              size="sm"
              onClick={() => setShowDeleteDialog(true)}
              disabled={isScanning}
              busy={isDeleting}
              busyLabel="切断中..."
            >
              切断する
            </Button>
          }
        >
          <div className="space-y-2 text-sm">
            {deleteError && <ErrorBanner message={deleteError} />}
            {isScanning && <p>スキャンの完了後に切断できます。</p>}
            <p className="text-muted-foreground">
              接続を切断し、seiton が預かっていた認証情報を破棄します。
              {isIssueIntegration
                ? '作成した Issue は GitHub に残りますが、タスクとの紐付けは解除され、接続し直しても元に戻りません。'
                : 'スキャンで検出した Location / Credential は残り、「切断済み連携由来」の要対応として表示されます。'}
            </p>
            <DocsLink slug="integrations/disconnect" label="連携先でのキー失効手順を見る" />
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

      <AWSConfigDialog
        open={showAWSConfigDialog}
        onClose={() => setShowAWSConfigDialog(false)}
        integrationId={integration.id}
        currentRoleArn={awsInfo?.roleArn ?? null}
        currentRegions={awsInfo?.regions ?? []}
        externalId={awsExternalId}
        onSaved={() => router.refresh()}
      />

      <CredentialDialog
        open={showCredentialDialog}
        onClose={() => setShowCredentialDialog(false)}
        integrationId={integration.id}
        integrationType={integration.type}
        hasExistingCredential={hasCredential}
        anthropicKeylessEnabled={anthropicKeylessEnabled}
        onSaved={() => router.refresh()}
      />

      {isIssueIntegration && (
        <IssueRepositoryDialog
          open={showRepositoryDialog}
          onClose={() => setShowRepositoryDialog(false)}
          integrationId={integration.id}
          currentRepository={gitHubIssuesInfo?.repository ?? ''}
          onSaved={() => router.refresh()}
        />
      )}

      {isIssueIntegration && (
        <IssueLabelsDialog
          open={showIssueLabelsDialog}
          onClose={() => setShowIssueLabelsDialog(false)}
          integrationId={integration.id}
          currentRules={issueRules}
          onSaved={() => router.refresh()}
        />
      )}

      <OwnerLabelsDialog
        open={showOwnerLabelsDialog}
        onClose={() => setShowOwnerLabelsDialog(false)}
        integrationId={integration.id}
        integrationType={integration.type}
        currentKeys={ownerLabelKeys}
        onSaved={() => router.refresh()}
      />

      <DeleteIntegrationDialog
        open={showDeleteDialog}
        integrationType={integration.type}
        isAnthropicKeyless={anthropicInfo !== null}
        onClose={() => setShowDeleteDialog(false)}
        integrationName={integration.displayName}
        onConfirm={handleDelete}
      />
    </div>
  )
}

/** 項目名・値・操作の 3 列。値が長い（ARN・メールアドレス等）場合は折り返す。未設定の値は「—」 */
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
      className="grid min-h-12 grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-5 py-2 text-sm sm:grid-cols-[9rem_1fr_auto]"
      data-testid="integration-setting-row"
    >
      <dt className="col-span-2 min-w-0 text-muted-foreground [overflow-wrap:anywhere] sm:col-span-1">{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">
        {children ?? <span className="text-muted-foreground">—</span>}
      </dd>
      {action && <dd>{action}</dd>}
    </div>
  )
}

function RowButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <Button size="sm" onClick={onClick}>
      {children}
    </Button>
  )
}

function Mono({ children }: { children: React.ReactNode }) {
  return <span className="font-mono">{children}</span>
}
