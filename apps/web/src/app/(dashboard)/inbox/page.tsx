'use client'

import { useEffect, useState, useCallback } from 'react'
import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { ErrorBanner } from '@/components/error-banner'
import { Button } from '@/components/ui/button'
import { List } from '@/components/ui/list'
import { Page, PageHeader } from '@/components/ui/page'
import { Pagination } from '@/components/ui/pagination'
import { SelectionBar } from '@/components/ui/selection'
import { Tabs } from '@/components/ui/tabs'
import { TaskRow, creatableIssueSubject, taskIssueSubject, taskRowKey } from './components/task-row'
import type { InputRequestItem, TaskItem } from './components/task-row'
import { RequestInputDialog } from './components/request-input-dialog'
import { UnlinkIssueDialog } from './components/unlink-issue-dialog'
import type { IssueLinkSummary } from '@seiton/db'
import { subjectKey, useIssueCreation, type IssueTarget } from './use-issue-creation'
import { useListView } from '@/hooks/use-list-view'
import { parsePageParam } from '@/lib/page-param'
import type { Pagination as PageInfo } from '@/lib/pagination'
import { TASK_TAB_VALUES, TASK_TYPE_LABELS, type TaskTabType } from '@/lib/task-types'

type TabType = TaskTabType

const PER_PAGE = 50

type Counts = Record<TabType, number>

// タブ名は行のバッジと同じ文言を使う（Record 型により種別追加時のラベル漏れはコンパイルエラーになる）
const TAB_LABELS: Record<TabType, string> = { all: 'すべて', ...TASK_TYPE_LABELS }

function parseTab(value: string | null): TabType {
  if (value && (TASK_TAB_VALUES as readonly string[]).includes(value)) {
    return value as TabType
  }
  return 'all'
}

type InboxView = {
  tab: TabType
  myTask: boolean
  /** 「漏洩」のタブで、対応不要にしたものも出す */
  includeDismissed: boolean
  page: number
}

function parseInboxView(params: Pick<URLSearchParams, 'get'>): InboxView {
  return {
    tab: parseTab(params.get('tab')),
    myTask: params.get('myTask') === 'true',
    includeDismissed: params.get('includeDismissed') === 'true',
    page: parsePageParam(params.get('page')),
  }
}

function toInboxQuery({ tab, myTask, includeDismissed, page }: InboxView): string {
  const params = new URLSearchParams({ tab })
  if (myTask) params.set('myTask', 'true')
  if (includeDismissed) params.set('includeDismissed', 'true')
  if (page > 1) params.set('page', String(page))
  return params.toString()
}

export default function InboxPage() {
  const [view, updateView] = useListView({ path: '/inbox', parse: parseInboxView, toQuery: toInboxQuery })
  const { tab: activeTab, myTask, page } = view
  const includeDismissed = activeTab === 'leaked' && view.includeDismissed
  const [tasks, setTasks] = useState<TaskItem[]>([])
  const [pageInfo, setPageInfo] = useState<Pick<PageInfo, 'totalCount' | 'totalPages'>>({ totalCount: 0, totalPages: 0 })
  const [counts, setCounts] = useState<Counts>(
    () => Object.fromEntries(TASK_TAB_VALUES.map((value) => [value, 0])) as Counts,
  )
  const [issueLinks, setIssueLinks] = useState<IssueLinkSummary[]>([])
  const issueCreation = useIssueCreation((link) => setIssueLinks((links) => [...links, link]))
  // 選択は行ではなく対象ごとに持つ。同じ対象の行はまとめて選ばれ、Issue は 1 件だけ作る
  const [selectedSubjects, setSelectedSubjects] = useState<ReadonlySet<string>>(new Set())
  const [hasDismissedLeaks, setHasDismissedLeaks] = useState(false)
  const [canManageIssues, setCanManageIssues] = useState(false)
  const [inputRequests, setInputRequests] = useState<InputRequestItem[]>([])
  const [canRequestInput, setCanRequestInput] = useState(false)
  const [requestInputTarget, setRequestInputTarget] = useState<{ locationId: string; title: string } | null>(null)
  const [unlinkTarget, setUnlinkTarget] = useState<{ link: IssueLinkSummary; title: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retryCount, setRetryCount] = useState(0)

  // タブや絞り込みを変えたら、1 ページ目に戻す
  function changeView(patch: Partial<InboxView>) {
    // 切り替えた直後に、前の条件の一覧を新しい条件の内容として見せない
    setLoading(true)
    setSelectedSubjects(new Set())
    issueCreation.clearBulkError()
    updateView({ page: 1, ...patch })
  }

  const fetchTasks = useCallback(async (signal: AbortSignal) => {
    setLoading(true)
    setLoadFailed(false)
    try {
      const params = new URLSearchParams({ type: activeTab, page: String(page), limit: String(PER_PAGE) })
      if (myTask) {
        params.set('myTask', 'true')
      }
      if (includeDismissed) params.set('includeDismissed', 'true')
      const res = await fetch(`/api/tasks?${params.toString()}`, { signal })
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      if (signal.aborted) return
      // 対応が進んで件数が減り、開いていたページがなくなったら、最後のページを開く
      const lastPage = Math.max(1, data.pagination.totalPages)
      if (page > lastPage) {
        updateView({ page: lastPage })
        return
      }
      setTasks(data.tasks)
      setPageInfo(data.pagination)
      setCounts(data.counts)
      setIssueLinks(data.issueLinks)
      setInputRequests(data.inputRequests)
      setCanRequestInput(data.canRequestInput)
      setHasDismissedLeaks(data.hasDismissedLeaks)
      setCanManageIssues(data.canManageIssues)
      setLoading(false)
    } catch (err) {
      if (signal.aborted) return
      console.error(err)
      setLoadFailed(true)
      setLoading(false)
    }
  }, [activeTab, myTask, includeDismissed, page, updateView])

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

  const inputRequestOf = (task: TaskItem) =>
    task.taskType === 'unlinked'
      ? (inputRequests.find(({ locationId }) => locationId === task.locationId) ?? null)
      : null

  const isCreatingIssue = (task: TaskItem) => {
    const subject = taskIssueSubject(task)
    return subject !== null && issueCreation.creating.includes(subjectKey(subject))
  }

  // 表示中のページで、まとめて Issue を作れる対象。作成できた対象はここから外れ、選択も消える
  const selectableTargets = new Map<string, IssueTarget>()
  if (canManageIssues) {
    for (const task of tasks) {
      const subject = creatableIssueSubject(task, issueLinkOf(task))
      if (subject && !selectableTargets.has(subjectKey(subject))) {
        selectableTargets.set(subjectKey(subject), { subject, rowKey: taskRowKey(task) })
      }
    }
  }
  const selectedTargets = [...selectableTargets].filter(([key]) => selectedSubjects.has(key)).map(([, target]) => target)
  const { progress } = issueCreation
  const isRunning = progress !== null

  const selectionOf = (task: TaskItem) => {
    if (!canManageIssues) return undefined
    const subject = creatableIssueSubject(task, issueLinkOf(task))
    if (!subject) return null
    const key = subjectKey(subject)
    return {
      checked: selectedSubjects.has(key),
      disabled: isRunning,
      onChange: (checked: boolean) =>
        setSelectedSubjects((prev) => new Set(checked ? [...prev, key] : [...prev].filter((value) => value !== key))),
    }
  }

  // まとめて作成している間は、一覧を切り替えると途中の結果を見失うため止めておく
  const viewControlProps = isRunning ? { inert: true, className: 'opacity-60' } : {}

  // 0 件の種別は出さない。選んでいるタブは、対応が終わって 0 件になっても残す
  // 漏洩は、対応不要にしたものしかなくても残す（そこから取り消せるように）
  const tabs = TASK_TAB_VALUES.filter(
    (value) =>
      value === 'all' || value === activeTab || counts[value] > 0 || (value === 'leaked' && hasDismissedLeaks),
  ).map((value) => ({ value, label: TAB_LABELS[value], count: counts[value] || undefined }))

  return (
    <Page>
      <PageHeader
        title="Task"
        actions={
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              disabled={isRunning}
              checked={myTask}
              onChange={(event) => changeView({ myTask: event.target.checked })}
              className="h-4 w-4 accent-primary"
            />
            自分のタスクだけ
          </label>
        }
      />

      <div {...viewControlProps}>
        <Tabs label="タスクの種別" value={activeTab} onChange={(tab) => tab !== activeTab && changeView({ tab })} tabs={tabs} className="mb-6" />
      </div>

      {activeTab === 'leaked' && (hasDismissedLeaks || includeDismissed) && (
        <label className="mb-3 flex items-center justify-end gap-2 text-sm">
          <input
            type="checkbox"
            disabled={isRunning}
            checked={includeDismissed}
            onChange={(event) => changeView({ includeDismissed: event.target.checked })}
            className="h-4 w-4 accent-primary"
          />
          対応不要にしたものも表示
        </label>
      )}

      {loading ? (
        <LoadingIndicator />
      ) : loadFailed ? (
        <LoadError onRetry={() => setRetryCount((count) => count + 1)} />
      ) : tasks.length === 0 ? (
        <EmptyState message="対応が必要なタスクはありません。" />
      ) : (
        <>
          {(selectableTargets.size > 0 || isRunning) && (
            <SelectionBar
              selectedCount={selectedTargets.length}
              selectableCount={selectableTargets.size}
              disabled={isRunning}
              onToggleAll={(selectAll) => setSelectedSubjects(new Set(selectAll ? selectableTargets.keys() : []))}
            >
              {progress ? (
                <>
                  <span role="status" className="text-muted-foreground">
                    Issue を作成中... {progress.finished} / {progress.total}
                  </span>
                  <Button size="sm" busy={issueCreation.isStopping} busyLabel="中止しています..." onClick={issueCreation.stop}>
                    中止する
                  </Button>
                </>
              ) : (
                selectedTargets.length > 0 && (
                  <Button size="sm" variant="primary" onClick={() => issueCreation.createIssues(selectedTargets)}>
                    {selectedTargets.length} 件の Issue を作成
                  </Button>
                )
              )}
            </SelectionBar>
          )}
          {issueCreation.bulkError && <ErrorBanner message={issueCreation.bulkError} className="mb-3" />}
          <List>
            {tasks.map((task) => (
              <TaskRow
                key={taskRowKey(task)}
                task={task}
                showType={activeTab === 'all'}
                issueLink={issueLinkOf(task)}
                inputRequest={inputRequestOf(task)}
                canRequestInput={canRequestInput}
                onRequestInput={setRequestInputTarget}
                canManageIssues={canManageIssues}
                isCreatingIssue={isCreatingIssue(task)}
                issueError={issueCreation.errorOf(taskRowKey(task))}
                onCreateIssue={(subject) => {
                  issueCreation.clearBulkError()
                  issueCreation.createIssue({ subject, rowKey: taskRowKey(task) })
                }}
                selection={selectionOf(task)}
                onUnlink={(link, title) => setUnlinkTarget({ link, title })}
              />
            ))}
          </List>
          <div {...viewControlProps}>
            <Pagination {...pageInfo} page={page} onChange={(next) => changeView({ page: next })} />
          </div>
        </>
      )}

      {requestInputTarget && (
        <RequestInputDialog
          key={requestInputTarget.locationId}
          target={requestInputTarget}
          onClose={() => setRequestInputTarget(null)}
          onRequested={(request) =>
            setInputRequests((requests) => [
              ...requests.filter(({ locationId }) => locationId !== request.locationId),
              request,
            ])
          }
        />
      )}
      <UnlinkIssueDialog
        target={unlinkTarget}
        onClose={() => setUnlinkTarget(null)}
        onUnlinked={(link) => setIssueLinks((links) => links.filter(({ id }) => id !== link.id))}
      />
    </Page>
  )
}
