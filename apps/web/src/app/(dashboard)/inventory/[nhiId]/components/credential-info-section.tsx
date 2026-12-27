'use client'

import NextLink from 'next/link'
import { EXPIRING_SOON_DAYS, getDeadlineState, rotationNoticeDays, type DeadlineState } from '@seiton/shared'
import { formatDate, isValidConfigUrl } from '@/lib/utils'
import { ServiceIcon } from '@/components/icons'
import { InlineCodeText } from '@/components/inline-code-text'

const SENSITIVITY_LABELS: Record<string, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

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
}

function getRotationState(credential: CredentialInfo): DeadlineState {
  if (!credential.rotationPeriodDays) return 'ok'
  const baseDate = credential.lastRotatedAt ?? credential.createdAt
  if (!baseDate) return 'ok'
  const dueDate = new Date(baseDate)
  dueDate.setDate(dueDate.getDate() + credential.rotationPeriodDays)
  return getDeadlineState(dueDate, rotationNoticeDays(credential.rotationPeriodDays))
}

function DeadlineBadge({ state, passedLabel }: { state: DeadlineState; passedLabel: string }) {
  if (state === 'ok') return null
  const className =
    state === 'passed' ? 'bg-red-50 text-red-700 ring-red-600/10' : 'bg-amber-50 text-amber-700 ring-amber-600/20'
  return (
    <span
      className={`ml-2 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}
    >
      {state === 'passed' ? passedLabel : '期限が近い'}
    </span>
  )
}

export type CredentialInfoSectionProps = {
  credential: CredentialInfo
}

export function CredentialInfoSection({ credential }: CredentialInfoSectionProps) {
  const rotationState = getRotationState(credential)
  const expiryState = credential.issuerExpiresAt
    ? getDeadlineState(new Date(credential.issuerExpiresAt), EXPIRING_SOON_DAYS)
    : 'ok'

  return (
    <section className="border rounded-lg p-5 bg-white">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-gray-900">Credential 情報</h3>
        {credential.enrichedAt && (
          <span className="text-xs text-gray-400">
            登録: {formatDate(credential.enrichedAt)}
            {credential.enrichmentSource && ` (${credential.enrichmentSource})`}
          </span>
        )}
      </div>
      {credential.managedIntegration && (
        <p className="mb-4 text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md px-3 py-2">
          このキーはインテグレーション「{credential.managedIntegration.displayName}」で使用中です。
          ローテーション・切断は{' '}
          <NextLink
            href={`/integrations/${credential.managedIntegration.id}`}
            className="underline hover:text-indigo-900"
          >
            インテグレーションの詳細
          </NextLink>{' '}
          から行えます。
        </p>
      )}
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
        <div className="sm:col-span-2">
          <dt className="text-gray-500">名前</dt>
          <dd className="text-gray-900 mt-0.5 break-all">
            {credential.name ?? <span className="text-gray-400">—</span>}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">サービス名</dt>
          <dd className="text-gray-900 mt-0.5">
            <span className="inline-flex items-center gap-1.5">
              <ServiceIcon serviceName={credential.service.name} />
              {credential.service.name}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">キータイプ</dt>
          <dd className="text-gray-900 mt-0.5">
            {credential.keyType.name}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">用途</dt>
          <dd className="text-gray-900 mt-0.5">
            {credential.purpose ?? <span className="text-gray-400">—</span>}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">機密レベル</dt>
          <dd className="text-gray-900 mt-0.5">
            {SENSITIVITY_LABELS[credential.sensitivityLevel] ?? credential.sensitivityLevel}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">オーナーチーム</dt>
          <dd className="text-gray-900 mt-0.5">
            {credential.ownerTeamName ?? <span className="text-gray-400">—</span>}
          </dd>
        </div>
        {credential.identifierHint && (
          <div>
            <dt className="text-gray-500">識別ヒント</dt>
            <dd className="font-mono text-gray-900 mt-0.5">{credential.identifierHint}</dd>
          </div>
        )}
        {credential.configUrl && isValidConfigUrl(credential.configUrl) && (
          <div>
            <dt className="text-gray-500">設定ページ</dt>
            <dd className="mt-0.5">
              <a
                href={credential.configUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 hover:text-blue-800 hover:underline text-sm"
              >
                外部サービスで開く ↗
              </a>
            </dd>
          </div>
        )}
        <div>
          <dt className="text-gray-500">最終ローテーション</dt>
          <dd className={`mt-0.5 ${rotationState === 'passed' ? 'text-red-600 font-medium' : 'text-gray-900'}`}>
            {credential.lastRotatedAt ? formatDate(credential.lastRotatedAt) : '—'}
            <DeadlineBadge state={rotationState} passedLabel="要ローテーション" />
          </dd>
        </div>
        {credential.rotationPeriodDays && (
          <div>
            <dt className="text-gray-500">ローテーション間隔</dt>
            <dd className="text-gray-900 mt-0.5">{credential.rotationPeriodDays}日</dd>
          </div>
        )}
        {credential.issuerExpiresAt && (
          <div>
            <dt className="text-gray-500">有効期限</dt>
            <dd className={`mt-0.5 ${expiryState === 'passed' ? 'text-red-600 font-medium' : 'text-gray-900'}`}>
              {formatDate(credential.issuerExpiresAt)}
              <DeadlineBadge state={expiryState} passedLabel="有効期限切れ" />
            </dd>
          </div>
        )}
        {/* 発行元の同期状況（自動検出 Credential のみ）。ガードの根拠を利用者が確認できるようにする */}
        {credential.sourceIntegration && (
          <div className="sm:col-span-2">
            <dt className="text-gray-500">発行元との同期</dt>
            <dd className="text-gray-900 mt-0.5">
              {credential.sourceIntegration.displayName}
              {credential.sourceIntegration.status === 'disconnected' ? (
                <span className="ml-1.5 text-xs text-gray-500">（切断済み。同期は停止しています）</span>
              ) : credential.issuerMissingSince ? (
                <span className="ml-1.5 text-xs text-amber-700">
                  {formatDate(credential.issuerMissingSince)} から発行元の一覧に見当たりません
                </span>
              ) : credential.issuerSyncedAt ? (
                <span className="ml-1.5 text-xs text-gray-500">
                  （発行元に存在することを {formatDate(credential.issuerSyncedAt)} に確認）
                </span>
              ) : null}
            </dd>
          </div>
        )}
        {/* 廃止方法（発行元でのキー失効手順）。プリセットキータイプのみ持つ */}
        {credential.revocationGuide && (
          <div className="sm:col-span-2">
            <dt className="text-gray-500">廃止方法</dt>
            <dd className="text-gray-900 mt-0.5">
              {credential.revocationGuide.text && (
                <InlineCodeText className="whitespace-pre-wrap" text={credential.revocationGuide.text} />
              )}
              {credential.revocationGuide.url && (
                <a
                  href={credential.revocationGuide.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-1.5 text-blue-600 hover:text-blue-800 hover:underline whitespace-nowrap"
                >
                  公式ドキュメントを開く ↗
                </a>
              )}
            </dd>
          </div>
        )}
        {/* null の理由（未使用 / seiton が取得していない / 権限不足）は区別できないため断定しない文言で出す */}
        <div>
          <dt className="text-gray-500">最終使用</dt>
          <dd className="text-gray-900 mt-0.5">
            {credential.lastUsedAt ? (
              formatDate(credential.lastUsedAt)
            ) : (
              <span className="text-gray-500">
                利用記録なし
                <span className="ml-1 text-xs text-gray-400">（未使用、または使用記録を取得していないため）</span>
              </span>
            )}
          </dd>
        </div>
      </dl>
    </section>
  )
}
