'use client'

import { ServiceIcon } from '@/components/icons'

const STATUS_STYLES: Record<string, string> = {
  active: 'bg-green-50 text-green-700 border-green-200',
  revoked: 'bg-red-50 text-red-600 border-red-200',
}

const STATUS_LABELS: Record<string, string> = {
  active: 'Active',
  revoked: 'Revoked',
}

export type CredentialDetailHeaderProps = {
  serviceName: string
  keyTypeName: string
  status: string
  onEdit: () => void
  onDelete: () => void
}

export function CredentialDetailHeader({
  serviceName,
  keyTypeName,
  status,
  onEdit,
  onDelete,
}: CredentialDetailHeaderProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 mb-6">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
        <ServiceIcon serviceName={serviceName} className="w-5 h-5 shrink-0" />
        <h2 className="text-xl font-bold truncate min-w-0">{serviceName}</h2>
        <span className="text-xs px-2 py-0.5 rounded border bg-gray-50 text-gray-600 border-gray-200 shrink-0">
          {keyTypeName}
        </span>
        <span
          className={`text-xs font-medium px-2 py-0.5 rounded border shrink-0 ${STATUS_STYLES[status] ?? 'bg-gray-50 text-gray-600 border-gray-200'}`}
        >
          {STATUS_LABELS[status] ?? status}
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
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
