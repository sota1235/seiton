'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2 } from 'lucide-react'
import { InboxItemCard } from './components/inbox-item-card'
import type { InboxItem } from './components/inbox-item-card'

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

  async function handleSendSlackDm(id: string) {
    setActionLoading(id)
    try {
      const res = await fetch(`/api/inbox/${id}/send-slack-dm`, { method: 'POST' })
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
              onSendSlackDm={handleSendSlackDm}
              isLoading={actionLoading === item.id}
            />
          ))}
        </div>
      )}
    </div>
  )
}
