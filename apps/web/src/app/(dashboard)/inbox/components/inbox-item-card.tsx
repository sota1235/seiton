import NextLink from 'next/link'
import { Link, AlertTriangle, RotateCcw, ClipboardList, Loader2 } from 'lucide-react'

export type InboxItemType = 'unlinked' | 'risk' | 'rotation_due' | 'audit'
export type InboxItemSeverity = 'critical' | 'high' | 'medium' | 'low'
export type InboxItemStatus = 'open' | 'in_progress' | 'resolved' | 'snoozed' | 'dismissed'

export type InboxItem = {
  id: string
  type: InboxItemType
  status: InboxItemStatus
  severity: InboxItemSeverity
  title: string
  description: string | null
  locationId: string | null
  substanceId: string | null
  riskId: string | null
  slackDmSentAt: string | null
  createdAt: string
}

const TYPE_LABELS: Record<InboxItemType, string> = {
  unlinked: '未紐付け',
  risk: 'リスク',
  rotation_due: 'ローテーション',
  audit: '棚卸し',
}

const TYPE_ICONS: Record<InboxItemType, React.ReactNode> = {
  unlinked: <Link className="w-4 h-4" />,
  risk: <AlertTriangle className="w-4 h-4" />,
  rotation_due: <RotateCcw className="w-4 h-4" />,
  audit: <ClipboardList className="w-4 h-4" />,
}

const SEVERITY_BADGE: Record<InboxItemSeverity, string> = {
  critical: 'bg-red-100 text-red-700 border-red-200',
  high: 'bg-orange-100 text-orange-700 border-orange-200',
  medium: 'bg-yellow-100 text-yellow-700 border-yellow-200',
  low: 'bg-gray-100 text-gray-600 border-gray-200',
}

const SEVERITY_LABELS: Record<InboxItemSeverity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

export function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffMins = Math.floor(diffMs / 60000)
  const diffHours = Math.floor(diffMins / 60)
  const diffDays = Math.floor(diffHours / 24)

  if (diffMins < 1) return 'たった今'
  if (diffMins < 60) return `${diffMins}分前`
  if (diffHours < 24) return `${diffHours}時間前`
  return `${diffDays}日前`
}

export type InboxItemCardProps = {
  item: InboxItem
  onResolve: (id: string) => void
  onSnooze: (id: string) => void
  onDismiss: (id: string) => void
  onSendSlackDm?: (id: string) => void
  isLoading: boolean
}

export function InboxItemCard({ item, onResolve, onSnooze, onDismiss, onSendSlackDm, isLoading }: InboxItemCardProps) {
  return (
    <div className="border rounded-lg p-4 bg-white shadow-sm hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <div className="mt-0.5 text-gray-500 shrink-0">{TYPE_ICONS[item.type]}</div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className="text-xs font-medium text-gray-500">{TYPE_LABELS[item.type]}</span>
              <span
                className={`text-xs font-medium px-2 py-0.5 rounded border ${SEVERITY_BADGE[item.severity]}`}
              >
                {SEVERITY_LABELS[item.severity]}
              </span>
              <span className="text-xs text-muted-foreground ml-auto">
                {formatRelativeTime(item.createdAt)}
              </span>
            </div>
            <p className="text-sm font-medium text-gray-900 truncate">{item.title}</p>
            {item.description && (
              <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{item.description}</p>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 mt-3 justify-end">
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin text-gray-400" />
        ) : (
          <>
            {item.type === 'unlinked' && (
              <>
                {item.locationId && onSendSlackDm && (
                  item.slackDmSentAt ? (
                    <span className="text-xs px-3 py-1.5 rounded border border-green-200 text-green-700 bg-green-50">
                      Slack 送信済み
                    </span>
                  ) : (
                    <button
                      onClick={() => onSendSlackDm(item.id)}
                      className="text-xs px-3 py-1.5 rounded border border-blue-200 text-blue-700 bg-blue-50 hover:bg-blue-100 transition-colors"
                    >
                      Slack で確認を送る
                    </button>
                  )
                )}
                {item.locationId && (
                  <NextLink
                    href={`/inventory/${item.locationId}`}
                    className="text-xs px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
                  >
                    手動で入力する
                  </NextLink>
                )}
                <button
                  onClick={() => onDismiss(item.id)}
                  className="text-xs px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  無視する
                </button>
              </>
            )}
            {item.type === 'risk' && (
              <>
                <button
                  onClick={() => onSnooze(item.id)}
                  className="text-xs px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  スヌーズ
                </button>
                <button
                  onClick={() => onResolve(item.id)}
                  className="text-xs px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
                >
                  対応済みにする
                </button>
              </>
            )}
            {item.type === 'rotation_due' && (
              <>
                <button
                  onClick={() => onSnooze(item.id)}
                  className="text-xs px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  スヌーズ
                </button>
                <button
                  onClick={() => onResolve(item.id)}
                  className="text-xs px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
                >
                  ローテーション済みにする
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
