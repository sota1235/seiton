'use client'

import Link from 'next/link'
import { formatDate } from '@/lib/utils'

const KEY_TYPE_LABELS: Record<string, string> = {
  pat: 'PAT',
  access_key: 'アクセスキー',
  service_account: 'サービスアカウント',
  api_key: 'APIキー',
  deploy_key: 'デプロイキー',
  oauth_token: 'OAuthトークン',
  ssh_key: 'SSHキー',
}

const SENSITIVITY_LABELS: Record<string, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

export type SubstanceInfo = {
  id: string
  serviceName: string
  keyType: string
  purpose: string | null
  permissions: string | null
  sensitivityLevel: string
  ownerTeamName: string | null
  ownerTeamId: string | null
  identifierHint: string | null
  lastRotatedAt: string | null
  rotationPeriodDays: number | null
  status: string
  enrichedAt: string | null
  enrichmentSource: string | null
  createdAt?: string | null
}

function isRotationDue(substance: SubstanceInfo): boolean {
  if (!substance.rotationPeriodDays) return false
  const baseDate = substance.lastRotatedAt ?? substance.createdAt
  if (!baseDate) return false
  const dueDate = new Date(baseDate)
  dueDate.setDate(dueDate.getDate() + substance.rotationPeriodDays)
  return dueDate <= new Date()
}

export type SubstanceInfoSectionProps = {
  substance: SubstanceInfo | null
  onEnrichClick?: () => void
  renderEditableField?: (field: string, value: string | null, label: string) => React.ReactNode
}

export function SubstanceInfoSection({ substance, onEnrichClick, renderEditableField }: SubstanceInfoSectionProps) {
  const rotationDue = substance ? isRotationDue(substance) : false
  if (!substance) {
    return (
      <section className="border rounded-lg p-5 bg-white">
        <h3 className="text-sm font-semibold text-gray-900 mb-4">Substance 情報</h3>
        <div className="text-center py-6">
          <p className="text-sm text-gray-500 mb-3">
            この NHI にはまだ Substance が紐付けられていません。
          </p>
          {onEnrichClick && (
            <button
              onClick={onEnrichClick}
              className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
            >
              Substance を登録する
            </button>
          )}
        </div>
      </section>
    )
  }

  return (
    <section className="border rounded-lg p-5 bg-white">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-gray-900">Substance 情報</h3>
          <Link
            href={`/inventory/substances/${substance.id}`}
            className="text-xs text-blue-600 hover:text-blue-800 hover:underline"
          >
            詳細を見る →
          </Link>
        </div>
        {substance.enrichedAt && (
          <span className="text-xs text-gray-400">
            登録: {formatDate(substance.enrichedAt)}
            {substance.enrichmentSource && ` (${substance.enrichmentSource})`}
          </span>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
        <div>
          <dt className="text-gray-500">サービス名</dt>
          <dd className="text-gray-900 mt-0.5">
            {renderEditableField
              ? renderEditableField('serviceName', substance.serviceName, 'サービス名')
              : substance.serviceName}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">キータイプ</dt>
          <dd className="text-gray-900 mt-0.5">
            {KEY_TYPE_LABELS[substance.keyType] ?? substance.keyType}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">用途</dt>
          <dd className="text-gray-900 mt-0.5">
            {renderEditableField
              ? renderEditableField('purpose', substance.purpose, '用途')
              : substance.purpose ?? <span className="text-gray-400">—</span>}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">権限</dt>
          <dd className="text-gray-900 mt-0.5">
            {renderEditableField
              ? renderEditableField('permissions', substance.permissions, '権限')
              : substance.permissions ?? <span className="text-gray-400">—</span>}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">機密レベル</dt>
          <dd className="text-gray-900 mt-0.5">
            {SENSITIVITY_LABELS[substance.sensitivityLevel] ?? substance.sensitivityLevel}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">オーナーチーム</dt>
          <dd className="text-gray-900 mt-0.5">
            {renderEditableField
              ? renderEditableField('ownerTeamName', substance.ownerTeamName, 'オーナーチーム')
              : substance.ownerTeamName ?? <span className="text-gray-400">—</span>}
          </dd>
        </div>
        {substance.identifierHint && (
          <div>
            <dt className="text-gray-500">識別ヒント</dt>
            <dd className="font-mono text-gray-900 mt-0.5">{substance.identifierHint}</dd>
          </div>
        )}
        <div>
          <dt className="text-gray-500">最終ローテーション</dt>
          <dd className={`mt-0.5 ${rotationDue ? 'text-red-600 font-medium' : 'text-gray-900'}`}>
            {substance.lastRotatedAt ? formatDate(substance.lastRotatedAt) : '—'}
            {rotationDue && (
              <span className="ml-2 inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-600/10">
                要ローテーション
              </span>
            )}
          </dd>
        </div>
        {substance.rotationPeriodDays && (
          <div>
            <dt className="text-gray-500">ローテーション間隔</dt>
            <dd className="text-gray-900 mt-0.5">{substance.rotationPeriodDays}日</dd>
          </div>
        )}
      </dl>
    </section>
  )
}
