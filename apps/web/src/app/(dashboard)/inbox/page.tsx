'use client'

import { useEffect, useState, useCallback } from 'react'
import { Link, AlertTriangle, RotateCcw, ClipboardList, Loader2 } from 'lucide-react'

type InboxItemType = 'unlinked' | 'risk' | 'rotation_due' | 'audit'
type InboxItemSeverity = 'critical' | 'high' | 'medium' | 'low'
type InboxItemStatus = 'open' | 'in_progress' | 'resolved' | 'snoozed' | 'dismissed'

type InboxItem = {
  id: string
  type: InboxItemType
  status: InboxItemStatus
  severity: InboxItemSeverity
  title: string
  description: string | null
  locationId: string | null
  substanceId: string | null
  riskId: string | null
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

function formatRelativeTime(dateStr: string): string {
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

type FilterState = {
  type: string
  severity: string
}

export default function InboxPage() {
  const [items, setItems] = useState<InboxItem[]>([])
  const [loading, setLoading] = useState(true)
  const [filters, setFilters] = useState<FilterState>({ type: '', severity: '' })
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  const fetchItems = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filters.type) params.set('type', filters.type)
      if (filters.severity) params.set('severity', filters.severity)

      const res = await fetch(`/api/inbox?${params}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setItems(data.items)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [filters])

  useEffect(() => {
    fetchItems()
  }, [fetchItems])

  async function handleResolve(id: string) {
    setActionLoading(id)
    try {
      const res = await fetch(`/api/inbox/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'resolved' }),
      })
      if (res.ok) await fetchItems()
    } finally {
      setActionLoading(null)
    }
  }

  async function handleSnooze(id: string) {
    setActionLoading(id)
    try {
      const res = await fetch(`/api/inbox/${id}/snooze`, { method: 'POST' })
      if (res.ok) await fetchItems()
    } finally {
      setActionLoading(null)
    }
  }

  async function handleDismiss(id: string) {
    setActionLoading(id)
    try {
      const res = await fetch(`/api/inbox/${id}/dismiss`, { method: 'POST' })
      if (res.ok) await fetchItems()
    } finally {
      setActionLoading(null)
    }
  }

  return (
    <div className="p-8 max-w-4xl">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold">Inbox</h2>
        <div className="flex items-center gap-3">
          <select
            value={filters.type}
            onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value }))}
            className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          >
            <option value="">すべての種別</option>
            <option value="unlinked">未紐付け</option>
            <option value="risk">リスク</option>
            <option value="rotation_due">ローテーション</option>
            <option value="audit">棚卸し</option>
          </select>
          <select
            value={filters.severity}
            onChange={(e) => setFilters((f) => ({ ...f, severity: e.target.value }))}
            className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          >
            <option value="">すべての重要度</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" />
          <span>読み込み中...</span>
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <p>未対応のアイテムはありません。</p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <InboxItemCard
              key={item.id}
              item={item}
              onResolve={handleResolve}
              onSnooze={handleSnooze}
              onDismiss={handleDismiss}
              isLoading={actionLoading === item.id}
            />
          ))}
        </div>
      )}
    </div>
  )
}

type InboxItemCardProps = {
  item: InboxItem
  onResolve: (id: string) => void
  onSnooze: (id: string) => void
  onDismiss: (id: string) => void
  isLoading: boolean
}

function InboxItemCard({ item, onResolve, onSnooze, onDismiss, isLoading }: InboxItemCardProps) {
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
