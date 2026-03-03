'use client'

import { useEffect, useState, useCallback } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { TaskCard } from './components/task-card'
import type { TaskItem } from './components/task-card'

type TabType = 'all' | 'unlinked' | 'rotation_due'

type Counts = {
  all: number
  unlinked: number
  rotation_due: number
}

const TABS: { value: TabType; label: string }[] = [
  { value: 'all', label: 'すべて' },
  { value: 'unlinked', label: '未紐付け' },
  { value: 'rotation_due', label: 'ローテーション' },
]

const validTabs: TabType[] = ['all', 'unlinked', 'rotation_due']

function parseTab(value: string | null): TabType {
  if (value && validTabs.includes(value as TabType)) {
    return value as TabType
  }
  return 'all'
}

export default function InboxPage() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [tasks, setTasks] = useState<TaskItem[]>([])
  const [counts, setCounts] = useState<Counts>({ all: 0, unlinked: 0, rotation_due: 0 })
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<TabType>(() => parseTab(searchParams.get('tab')))

  const handleTabChange = useCallback((tab: TabType) => {
    setActiveTab(tab)
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', tab)
    router.replace(`?${params.toString()}`)
  }, [searchParams, router])

  const fetchTasks = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/tasks?type=${activeTab}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setTasks(data.tasks)
      setCounts(data.counts)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [activeTab])

  useEffect(() => {
    fetchTasks()
  }, [fetchTasks])

  return (
    <div className="p-8 max-w-4xl">
      <h2 className="text-2xl font-bold mb-6">タスク</h2>

      <div className="flex gap-1 mb-6 border-b">
        {TABS.map((tab) => (
          <button
            key={tab.value}
            onClick={() => handleTabChange(tab.value)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.value
                ? 'border-gray-900 text-gray-900'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab.label}
            {counts[tab.value] > 0 && (
              <span className="ml-1.5 inline-flex items-center justify-center rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                {counts[tab.value]}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" />
          <span>読み込み中...</span>
        </div>
      ) : tasks.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <p>未対応のタスクはありません。</p>
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((task) => (
            <TaskCard
              key={task.taskType === 'unlinked' ? task.locationId : task.substanceId}
              task={task}
            />
          ))}
        </div>
      )}
    </div>
  )
}
