'use client'

export type SeverityLevel = 'critical' | 'high' | 'medium' | 'low'

const SEVERITY_STYLES: Record<SeverityLevel, string> = {
  critical: 'bg-red-100 text-red-700 border-red-200',
  high: 'bg-orange-100 text-orange-700 border-orange-200',
  medium: 'bg-yellow-100 text-yellow-700 border-yellow-200',
  low: 'bg-gray-100 text-gray-600 border-gray-200',
}

const SEVERITY_LABELS: Record<SeverityLevel, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

export type SeverityBadgeProps = {
  severity: SeverityLevel | null
}

export function SeverityBadge({ severity }: SeverityBadgeProps) {
  if (!severity) {
    return (
      <span className="text-xs px-2 py-0.5 rounded border bg-gray-50 text-gray-400 border-gray-100">
        —
      </span>
    )
  }

  return (
    <span
      className={`text-xs font-medium px-2 py-0.5 rounded border ${SEVERITY_STYLES[severity]}`}
    >
      {SEVERITY_LABELS[severity]}
    </span>
  )
}
