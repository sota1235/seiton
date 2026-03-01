'use client'

import { SeverityBadge } from '../../../components/severity-badge'
import type { SeverityLevel } from '../../../components/severity-badge'

const KEY_TYPE_LABELS: Record<string, string> = {
  pat: 'PAT',
  access_key: 'アクセスキー',
  service_account: 'サービスアカウント',
  api_key: 'APIキー',
  deploy_key: 'デプロイキー',
  oauth_token: 'OAuthトークン',
  ssh_key: 'SSHキー',
}

const STATUS_STYLES: Record<string, string> = {
  active: 'bg-green-50 text-green-700 border-green-200',
  revoked: 'bg-red-50 text-red-600 border-red-200',
}

const STATUS_LABELS: Record<string, string> = {
  active: 'Active',
  revoked: 'Revoked',
}

export type SubstanceDetailHeaderProps = {
  serviceName: string
  keyType: string
  status: string
  highestRiskSeverity: SeverityLevel | null
  onEdit: () => void
  onDelete: () => void
}

export function SubstanceDetailHeader({
  serviceName,
  keyType,
  status,
  highestRiskSeverity,
  onEdit,
  onDelete,
}: SubstanceDetailHeaderProps) {
  return (
    <div className="flex items-center justify-between mb-6">
      <div className="flex items-center gap-3">
        <h2 className="text-xl font-bold">{serviceName}</h2>
        <span className="text-xs px-2 py-0.5 rounded border bg-gray-50 text-gray-600 border-gray-200">
          {KEY_TYPE_LABELS[keyType] ?? keyType}
        </span>
        <span
          className={`text-xs font-medium px-2 py-0.5 rounded border ${STATUS_STYLES[status] ?? 'bg-gray-50 text-gray-600 border-gray-200'}`}
        >
          {STATUS_LABELS[status] ?? status}
        </span>
        <SeverityBadge severity={highestRiskSeverity} />
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={onEdit}
          className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
        >
          編集
        </button>
        {status !== 'revoked' && (
          <button
            onClick={onDelete}
            className="text-sm px-4 py-2 rounded border border-red-200 text-red-600 hover:bg-red-50 transition-colors"
          >
            削除
          </button>
        )}
      </div>
    </div>
  )
}
