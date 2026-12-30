'use client'

import NextLink from 'next/link'
import { EXPIRING_SOON_DAYS, getDeadlineState, rotationNoticeDays, type DeadlineState } from '@seiton/shared'
import { formatDate, isValidConfigUrl } from '@/lib/utils'
import { ServiceIcon } from '@/components/icons'
import { ExternalLink } from '@/components/external-link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list'
import { Section } from '@/components/ui/section'
import { sensitivityLabel } from '@/lib/constants'
import { CredentialStatusBadges } from '../../components/credential-status-badges'
import { hasPermissions, PermissionsDisplay } from '../../components/permissions-display'
import { InlineCodeText } from '@/components/inline-code-text'

export type CredentialInfo = {
  id: string
  service: { id: string; name: string; iconUrl?: string | null }
  keyType: { id: string; name: string }
  /** 一覧で見分けるための任意の表示名。未設定なら null */
  name?: string | null
  purpose: string | null
  permissions: unknown
  sensitivityLevel: string
  ownerTeamName: string | null
  ownerTeamId: string | null
  identifierHint: string | null
  configUrl: string | null
  lastRotatedAt: string | null
  /** 最終使用日時。スキャナが使用記録を取得できた場合のみ値が入り、それ以外（未使用・取得対象外）は null */
  lastUsedAt: string | null
  rotationPeriodDays: number | null
  status: string
  /** 発行元が返した状態（スキャナ専用列）。手動管理では null */
  issuerStatus?: string | null
  /** 発行元の一覧から消えていた最初の時刻。null = 直近のスキャンで確認済みか同期対象外 */
  issuerMissingSince?: string | null
  /** 人間による廃止予定の宣言 */
  plannedAction?: string | null
  /** 廃止予定の理由メモ。宣言の取り消しで削除される */
  plannedActionNote?: string | null
  /** 発行元同期しているインテグレーション。null = 手動管理 */
  sourceIntegrationId?: string | null
  /** 発行元同期しているインテグレーションの表示情報（存在の同期の状況表示に使う） */
  sourceIntegration?: { id: string; displayName: string; status: string } | null
  /** 発行元の情報を最後に正常取得できた時刻 */
  issuerSyncedAt?: string | null
  /** 発行元が決めた有効期限。null = 期限なし、または取得できない連携 */
  issuerExpiresAt?: string | null
  /** キータイプの廃止方法ガイド（プリセット由来のみ。カスタムは null） */
  revocationGuide?: { url: string | null; text: string | null } | null
  enrichedAt: string | null
  enrichmentSource: string | null
  createdAt?: string | null
  /** 接続中インテグレーションの管理 Credential（セルフインベントリ）の場合の表示情報 */
  managedIntegration?: { id: string; displayName: string } | null
  /** 入れ替え元（このキーの前に使っていたキー） */
  replaces?: ReplacementCredential | null
  /** 入れ替え先（このキーの代わりに使う新しいキー） */
  replacedBy?: ReplacementCredential | null
}

export type ReplacementCredential = {
  id: string
  name: string | null
  identifierHint: string | null
  status: string
  issuerStatus: string | null
  issuerMissingSince: string | null
  plannedAction: string | null
}

function getRotationState(credential: CredentialInfo): DeadlineState {
  // 入れ替え済みのキーは失効させるだけなので、ローテーションを促さない（Task の条件と同じ）
  if (!credential.rotationPeriodDays || credential.replacedBy) return 'ok'
  const baseDate = credential.lastRotatedAt ?? credential.createdAt
  if (!baseDate) return 'ok'
  const dueDate = new Date(baseDate)
  dueDate.setDate(dueDate.getDate() + credential.rotationPeriodDays)
  return getDeadlineState(dueDate, rotationNoticeDays(credential.rotationPeriodDays))
}

function DeadlineBadge({ state, passedLabel }: { state: DeadlineState; passedLabel: string }) {
  if (state === 'ok') return null
  return (
    <Badge tone={state === 'passed' ? 'danger' : 'warning'} className="ml-2">
      {state === 'passed' ? passedLabel : '期限が近い'}
    </Badge>
  )
}

function ReplacementLink({ credential }: { credential: ReplacementCredential }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <NextLink href={`/inventory/credentials/${credential.id}`} className="text-link underline underline-offset-2 hover:text-foreground">
        {credential.name ?? '名前未設定'}
      </NextLink>
      {credential.identifierHint && (
        <span className="font-mono text-xs text-muted-foreground">{credential.identifierHint}</span>
      )}
      <CredentialStatusBadges credential={credential} />
    </span>
  )
}

export type CredentialInfoSectionProps = {
  credential: CredentialInfo
  /** 入れ替えの記録を取り消す。権限がないときは渡さない */
  onUndoReplacement?: () => void
}

export function CredentialInfoSection({ credential, onUndoReplacement }: CredentialInfoSectionProps) {
  const rotationState = getRotationState(credential)
  const expiryState = credential.issuerExpiresAt
    ? getDeadlineState(new Date(credential.issuerExpiresAt), EXPIRING_SOON_DAYS)
    : 'ok'

  return (
    <Section title="Credential 情報">
      {credential.managedIntegration && (
        <p className="mb-4 rounded-md bg-info-subtle px-3 py-2 text-xs text-info">
          このキーはインテグレーション「{credential.managedIntegration.displayName}」で使用中です。
          ローテーション・切断は{' '}
          <NextLink href={`/integrations/${credential.managedIntegration.id}`} className="underline">
            インテグレーションの詳細
          </NextLink>{' '}
          から行えます。
        </p>
      )}
      <DescriptionList>
        <DescriptionItem term="サービス">
          <span className="inline-flex items-center gap-1.5">
            <ServiceIcon serviceName={credential.service.name} />
            {credential.service.name}
          </span>
        </DescriptionItem>
        <DescriptionItem term="キータイプ">{credential.keyType.name}</DescriptionItem>
        <DescriptionItem term="用途">{credential.purpose}</DescriptionItem>
        <DescriptionItem term="機密レベル">
          {sensitivityLabel(credential.sensitivityLevel)}
        </DescriptionItem>
        <DescriptionItem term="オーナーチーム">{credential.ownerTeamName}</DescriptionItem>
        {credential.identifierHint && (
          <DescriptionItem term="識別ヒント" className="font-mono">
            {credential.identifierHint}
          </DescriptionItem>
        )}
        {credential.replaces && (
          <DescriptionItem term="入れ替え元" wide>
            <ReplacementLink credential={credential.replaces} />
          </DescriptionItem>
        )}
        {credential.replacedBy && (
          <DescriptionItem term="入れ替え先" wide>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <ReplacementLink credential={credential.replacedBy} />
              {onUndoReplacement && (
                <Button size="sm" onClick={onUndoReplacement}>
                  入れ替えの記録を取り消す
                </Button>
              )}
            </span>
          </DescriptionItem>
        )}
        {credential.configUrl && isValidConfigUrl(credential.configUrl) && (
          <DescriptionItem term="設定ページ">
            <ExternalLink href={credential.configUrl}>外部サービスで開く</ExternalLink>
          </DescriptionItem>
        )}
        <DescriptionItem term="最終ローテーション">
          {credential.lastRotatedAt ? formatDate(credential.lastRotatedAt) : '—'}
          <DeadlineBadge state={rotationState} passedLabel="要ローテーション" />
        </DescriptionItem>
        {credential.rotationPeriodDays && (
          <DescriptionItem term="ローテーション間隔">{credential.rotationPeriodDays}日</DescriptionItem>
        )}
        {credential.issuerExpiresAt && (
          <DescriptionItem term="有効期限">
            {formatDate(credential.issuerExpiresAt)}
            <DeadlineBadge state={expiryState} passedLabel="有効期限切れ" />
          </DescriptionItem>
        )}
        {/* null の理由（未使用 / seiton が取得していない / 権限不足）は区別できないため断定しない文言で出す */}
        <DescriptionItem term="最終使用">
          {credential.lastUsedAt ? (
            formatDate(credential.lastUsedAt)
          ) : (
            <span className="text-muted-foreground">
              利用記録なし
              <span className="ml-1 text-xs">（未使用、または使用記録を取得していないため）</span>
            </span>
          )}
        </DescriptionItem>
        {credential.enrichedAt && <DescriptionItem term="登録日">{formatDate(credential.enrichedAt)}</DescriptionItem>}
        {hasPermissions(credential.permissions) && (
          <DescriptionItem term="権限" wide>
            <PermissionsDisplay permissions={credential.permissions} />
          </DescriptionItem>
        )}
        {/* 発行元の同期状況（自動検出 Credential のみ）。ガードの根拠を利用者が確認できるようにする */}
        {credential.sourceIntegration && (
          <DescriptionItem term="発行元との同期" wide>
            {credential.sourceIntegration.displayName}
            {credential.sourceIntegration.status === 'disconnected' ? (
              <span className="ml-1.5 text-xs text-muted-foreground">（切断済み。同期は停止しています）</span>
            ) : credential.issuerMissingSince ? (
              <span className="ml-1.5 text-xs text-warning">
                {formatDate(credential.issuerMissingSince)} から発行元の一覧に見当たりません
              </span>
            ) : credential.issuerSyncedAt ? (
              <span className="ml-1.5 text-xs text-muted-foreground">
                （発行元に存在することを {formatDate(credential.issuerSyncedAt)} に確認）
              </span>
            ) : null}
          </DescriptionItem>
        )}
        {/* 廃止方法（発行元でのキー失効手順）。プリセットキータイプのみ持つ */}
        {credential.revocationGuide && (
          <DescriptionItem term="廃止方法" wide>
            {credential.revocationGuide.text && (
              <InlineCodeText className="whitespace-pre-wrap" text={credential.revocationGuide.text} />
            )}
            {credential.revocationGuide.url && (
              <ExternalLink href={credential.revocationGuide.url} className="ml-1.5 whitespace-nowrap">
                公式ドキュメントを開く
              </ExternalLink>
            )}
          </DescriptionItem>
        )}
      </DescriptionList>
    </Section>
  )
}
