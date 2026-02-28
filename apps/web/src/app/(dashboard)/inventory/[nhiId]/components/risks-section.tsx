'use client'

import { SeverityBadge } from '../../components/severity-badge'
import type { SeverityLevel } from '../../components/severity-badge'

export type RiskItem = {
  id: string
  severity: string
  status: string
  policyName: string | null
  detectedAt: string
  resolvedAt: string | null
}

export type RisksSectionProps = {
  risks: RiskItem[]
}

const STATUS_LABELS: Record<string, string> = {
  open: '未対応',
  resolved: '解決済み',
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function RisksSection({ risks }: RisksSectionProps) {
  return (
    <section className="border rounded-lg p-5 bg-white">
      <h3 className="text-sm font-semibold text-gray-900 mb-4">
        リスク
        {risks.length > 0 && (
          <span className="ml-1.5 text-xs text-gray-400 font-normal">({risks.length})</span>
        )}
      </h3>
      {risks.length === 0 ? (
        <p className="text-sm text-gray-500">検出されたリスクはありません。</p>
      ) : (
        <div className="space-y-2">
          {risks.map((risk) => (
            <div
              key={risk.id}
              className="flex items-center justify-between p-3 border rounded-md bg-gray-50"
            >
              <div className="flex items-center gap-3">
                <SeverityBadge severity={risk.severity as SeverityLevel} />
                <span className="text-sm text-gray-900">
                  {risk.policyName ?? '不明なポリシー'}
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span
                  className={`px-2 py-0.5 rounded ${
                    risk.status === 'open'
                      ? 'bg-red-50 text-red-600'
                      : 'bg-green-50 text-green-600'
                  }`}
                >
                  {STATUS_LABELS[risk.status] ?? risk.status}
                </span>
                <span className="text-gray-400">{formatDate(risk.detectedAt)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
