'use client'

import { useEffect, useState, useCallback } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { User } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { TaskCard, TASK_TYPE_LABELS } from './components/task-card'
import type { TaskItem } from './components/task-card'
import { TASK_TAB_VALUES, type TaskTabType } from '@/lib/task-types'

type TabType = TaskTabType

type Counts = Record<TabType, number>

// タブ名はカードのバッジと同じ文言を使う（Record 型により種別追加時のラベル漏れはコンパイルエラーになる）
const TAB_LABELS: Record<TabType, string> = { all: 'すべて', ...TASK_TYPE_LABELS }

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
  const [counts, setCounts] = useState<Counts>(
    () => Object.fromEntries(TASK_TAB_VALUES.map((value) => [value, 0])) as Counts,
  )
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retryCount, setRetryCount] = useState(0)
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
    if (tab === activeTab) return
    // 切り替えた直後に、前のタブの一覧を新しいタブの内容として見せない
    setLoading(true)
    setActiveTab(tab)
    updateSearchParams({ tab })
  }, [activeTab, updateSearchParams])

  const handleMyTaskToggle = useCallback(() => {
    const next = !myTask
    setLoading(true)
    setMyTask(next)
    updateSearchParams({ myTask: next ? 'true' : '' })
  }, [myTask, updateSearchParams])

  const fetchTasks = useCallback(async (signal: AbortSignal) => {
    setLoading(true)
    setLoadFailed(false)
    try {
      const params = new URLSearchParams({ type: activeTab })
      if (myTask) {
        params.set('myTask', 'true')
      }
      const res = await fetch(`/api/tasks?${params.toString()}`, { signal })
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (signal.aborted) return
      setTasks(data.tasks)
      setCounts(data.counts)
    } catch (err) {
      if (signal.aborted) return
      console.error(err)
      setLoadFailed(true)
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [activeTab, myTask])

  useEffect(() => {
    // 条件を切り替えたら前の取得を中断する（遅れて届いた応答が、今の一覧を上書きしないように）
    const controller = new AbortController()
    fetchTasks(controller.signal)
    return () => controller.abort()
  }, [fetchTasks, retryCount])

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
        <LoadingIndicator />
      ) : loadFailed ? (
        <LoadError onRetry={() => setRetryCount((count) => count + 1)} />
      ) : tasks.length === 0 ? (
        <EmptyState message="対応が必要なタスクはありません。" />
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
