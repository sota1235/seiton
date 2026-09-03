'use client'

import { useEffect, useState, useCallback } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Loader2, User } from 'lucide-react'
import { TaskCard } from './components/task-card'
import type { TaskItem } from './components/task-card'
import { TASK_TAB_VALUES, type TaskTabType } from '@/lib/task-types'

type TabType = TaskTabType

type Counts = Record<TabType, number>

// Record 型により、タスク種別を追加するとラベル定義漏れがコンパイルエラーになる
const TAB_LABELS: Record<TabType, string> = {
  all: 'すべて',
  unlinked: '未紐付け',
  rotation_due: 'ローテーション',
  note_unattached: 'Note未紐付け',
  revoke_pending: '廃止予定',
  issuer_dead: '発行元で失効',
  issuer_missing: '発行元で未確認',
  links_all_dead: '設置先が全滅',
  dead_key_deployed: '失効鍵が残存',
  integration_disconnected: '切断済み連携由来',
  archived_but_present: 'アーカイブ後も存在',
}

const TABS = TASK_TAB_VALUES.map((value) => ({ value, label: TAB_LABELS[value] }))

function parseTab(value: string | null): TabType {
  if (value && (TASK_TAB_VALUES as readonly string[]).includes(value)) {
    return value as TabType
  }
  return 'all'
}

function parseMyTask(value: string | null): boolean {
  return value === 'true'
}

export default function InboxPage() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [tasks, setTasks] = useState<TaskItem[]>([])
  const [counts, setCounts] = useState<Counts>({ all: 0, unlinked: 0, rotation_due: 0, note_unattached: 0, revoke_pending: 0, issuer_dead: 0, issuer_missing: 0, links_all_dead: 0, dead_key_deployed: 0, integration_disconnected: 0, archived_but_present: 0 })
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<TabType>(() => parseTab(searchParams.get('tab')))
  const [myTask, setMyTask] = useState(() => parseMyTask(searchParams.get('myTask')))

  const updateSearchParams = useCallback((updates: Record<string, string>) => {
    const params = new URLSearchParams(searchParams.toString())
    for (const [key, value] of Object.entries(updates)) {
      if (value) {
        params.set(key, value)
      } else {
        params.delete(key)
      }
    }
    router.replace(`?${params.toString()}`)
  }, [searchParams, router])

  const handleTabChange = useCallback((tab: TabType) => {
    setActiveTab(tab)
    updateSearchParams({ tab })
  }, [updateSearchParams])

  const handleMyTaskToggle = useCallback(() => {
    const next = !myTask
    setMyTask(next)
    updateSearchParams({ myTask: next ? 'true' : '' })
  }, [myTask, updateSearchParams])

  const fetchTasks = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ type: activeTab })
      if (myTask) {
        params.set('myTask', 'true')
      }
      const res = await fetch(`/api/tasks?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setTasks(data.tasks)
      setCounts(data.counts)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [activeTab, myTask])

  useEffect(() => {
    fetchTasks()
  }, [fetchTasks])

  return (
    <div className="p-4 sm:p-8 max-w-4xl">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold">Task</h2>
        <button
          onClick={handleMyTaskToggle}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
            myTask
              ? 'bg-gray-900 text-white'
              : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
          }`}
        >
          <User className="h-3.5 w-3.5" />
          My Task
        </button>
      </div>

      <div className="flex gap-1 mb-6 border-b overflow-x-auto">
        {TABS.map((tab) => (
          <button
            key={tab.value}
            onClick={() => handleTabChange(tab.value)}
            className={`shrink-0 whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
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
          <p>No open tasks.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((task) => (
            <TaskCard
              key={
                'entityId' in task
                  ? `${task.taskType}-${task.entity}-${task.entityId}`
                  : 'locationId' in task
                    ? `${task.taskType}-${task.locationId}`
                    : `${task.taskType}-${task.credentialId}`
              }
              task={task}
            />
          ))}
        </div>
      )}
    </div>
  )
}
