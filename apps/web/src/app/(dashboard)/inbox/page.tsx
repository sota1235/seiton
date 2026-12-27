'use client'

import { useEffect, useState, useCallback } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { List } from '@/components/ui/list'
import { Page, PageHeader } from '@/components/ui/page'
import { Tabs } from '@/components/ui/tabs'
import { TaskRow, taskIssueSubject } from './components/task-row'
import type { TaskItem } from './components/task-row'
import { UnlinkIssueDialog } from './components/unlink-issue-dialog'
import type { IssueLinkSummary, IssueSubject } from '@seiton/db'
import { TASK_TAB_VALUES, TASK_TYPE_LABELS, type TaskTabType } from '@/lib/task-types'

type TabType = TaskTabType

type Counts = Record<TabType, number>

// タブ名は行のバッジと同じ文言を使う（Record 型により種別追加時のラベル漏れはコンパイルエラーになる）
const TAB_LABELS: Record<TabType, string> = { all: 'すべて', ...TASK_TYPE_LABELS }

function parseTab(value: string | null): TabType {
  if (value && (TASK_TAB_VALUES as readonly string[]).includes(value)) {
    return value as TabType
  }
  return 'all'
}

function parseMyTask(value: string | null): boolean {
  return value === 'true'
}

const subjectKey = ({ type, id }: IssueSubject) => `${type}:${id}`

export default function InboxPage() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [tasks, setTasks] = useState<TaskItem[]>([])
  const [counts, setCounts] = useState<Counts>(
    () => Object.fromEntries(TASK_TAB_VALUES.map((value) => [value, 0])) as Counts,
  )
  const [issueLinks, setIssueLinks] = useState<IssueLinkSummary[]>([])
  const [creatingSubjects, setCreatingSubjects] = useState<string[]>([])
  const [canManageIssues, setCanManageIssues] = useState(false)
  const [unlinkTarget, setUnlinkTarget] = useState<{ link: IssueLinkSummary; title: string } | null>(null)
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
      setIssueLinks(data.issueLinks)
      setCanManageIssues(data.canManageIssues)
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

  const issueLinkBySubject = new Map(
    issueLinks.map((link) => [subjectKey({ type: link.subjectType, id: link.subjectId }), link]),
  )
  const issueLinkOf = (task: TaskItem) => {
    const subject = taskIssueSubject(task)
    return subject ? (issueLinkBySubject.get(subjectKey(subject)) ?? null) : null
  }

  const isCreatingIssue = (task: TaskItem) => {
    const subject = taskIssueSubject(task)
    return subject !== null && creatingSubjects.includes(subjectKey(subject))
  }

  // 0 件の種別は出さない。選んでいるタブは、対応が終わって 0 件になっても残す
  const tabs = TASK_TAB_VALUES.filter((value) => value === 'all' || value === activeTab || counts[value] > 0).map(
    (value) => ({ value, label: TAB_LABELS[value], count: counts[value] || undefined }),
  )

  return (
    <Page>
      <PageHeader
        title="Task"
        actions={
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={myTask} onChange={handleMyTaskToggle} className="h-4 w-4 accent-primary" />
            自分のタスクだけ
          </label>
        }
      />

      <Tabs label="タスクの種別" value={activeTab} onChange={handleTabChange} tabs={tabs} className="mb-6" />

      {loading ? (
        <LoadingIndicator />
      ) : loadFailed ? (
        <LoadError onRetry={() => setRetryCount((count) => count + 1)} />
      ) : tasks.length === 0 ? (
        <EmptyState message="対応が必要なタスクはありません。" />
      ) : (
        <List>
          {tasks.map((task) => (
            <TaskRow
              key={
                'entityId' in task
                  ? `${task.taskType}-${task.entity}-${task.entityId}`
                  : 'locationId' in task
                    ? `${task.taskType}-${task.locationId}`
                    : `${task.taskType}-${task.credentialId}`
              }
              task={task}
              showType={activeTab === 'all'}
              issueLink={issueLinkOf(task)}
              canManageIssues={canManageIssues}
              isCreatingIssue={isCreatingIssue(task)}
              onCreatingIssueChange={(subject, isCreating) =>
                setCreatingSubjects((keys) => [
                  ...keys.filter((key) => key !== subjectKey(subject)),
                  ...(isCreating ? [subjectKey(subject)] : []),
                ])
              }
              onIssueCreated={(link) => setIssueLinks((links) => [...links, link])}
              onUnlink={(link, title) => setUnlinkTarget({ link, title })}
            />
          ))}
        </List>
      )}

      <UnlinkIssueDialog
        target={unlinkTarget}
        onClose={() => setUnlinkTarget(null)}
        onUnlinked={(link) => setIssueLinks((links) => links.filter(({ id }) => id !== link.id))}
      />
    </Page>
  )
}
