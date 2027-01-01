'use client'

import { useEffect, useState, useCallback } from 'react'
import { EmptyState } from '@/components/empty-state'
import { BrandIcon } from '@/components/icons/brand-icon'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { BulkActionBar } from '@/components/bulk-action-bar'
import { List } from '@/components/ui/list'
import { Page, PageHeader } from '@/components/ui/page'
import { Pagination } from '@/components/ui/pagination'
import { Tabs } from '@/components/ui/tabs'
import { TaskRow, taskIssueSubject, taskRowKey } from './components/task-row'
import type { InputRequestItem, TaskItem } from './components/task-row'
import { RequestInputDialog } from './components/request-input-dialog'
import { UnlinkIssueDialog } from './components/unlink-issue-dialog'
import type { IssueLinkSummary } from '@seiton/db'
import { createIssueAction } from './create-issue-action'
import { groupTaskTargets, subjectKey, taskSubject, type TaskTarget } from './task-targets'
import { useBulkActions } from '@/hooks/use-bulk-actions'
import { useListView } from '@/hooks/use-list-view'
import { useSelection } from '@/hooks/use-selection'
import { applicableTargets } from '@/lib/bulk-action'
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
  const scope = toInboxQuery(view)
  const selection = useSelection(scope)
  const bulk = useBulkActions<TaskTarget>({ scope, onBulkDone: ({ key }) => selection.toggle(key, false) })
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

  const targetByKey = groupTaskTargets(tasks)
  const targets = [...targetByKey.values()]
  const targetOf = (task: TaskItem) => {
    const subject = taskSubject(task)
    return subject ? (targetByKey.get(subjectKey(subject)) ?? null) : null
  }

  const issueAction = createIssueAction({
    issueLinkOf: ({ key }) => issueLinkBySubject.get(key) ?? null,
    onCreated: (link) => setIssueLinks((links) => [...links, link]),
  })
  // 一括の操作を足すときは、使える人にだけここへ並べる
  const actions = canManageIssues ? [issueAction] : []

  const { progress } = bulk
  const isRunning = progress !== null
  // できる操作が 1 つもないページでは、選ばせない
  const isSelectable = isRunning || actions.some((action) => applicableTargets(action, targets).length > 0)

  const selectionOf = (task: TaskItem) => {
    if (!isSelectable) return undefined
    const target = targetOf(task)
    if (!target) return null
    return {
      checked: selection.has(target.key),
      disabled: isRunning,
      onChange: (checked: boolean) => selection.toggle(target.key, checked),
    }
  }

  // まとめて処理している間は、一覧を切り替えると途中の結果を見失うため止めておく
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
        image={!loading && !loadFailed && tasks.length > 0 && <BrandIcon variant="messy" size={56} className="sm:-my-3" />}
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
        <EmptyState message="対応が必要なタスクはありません。" image={<BrandIcon variant="tidy" size={144} />} />
      ) : (
        <>
          {isSelectable && (
            <BulkActionBar
              targets={targets}
              selected={targets.filter(({ key }) => selection.has(key))}
              actions={actions}
              progress={progress}
              isStopping={bulk.isStopping}
              isBusy={bulk.hasBusy}
              summaryError={bulk.summaryError}
              onToggleAll={(selectAll) => selection.replace(selectAll ? targetByKey.keys() : [])}
              onRun={bulk.runAll}
              onStop={bulk.stop}
            />
          )}
          <List>
            {tasks.map((task) => {
              const target = targetOf(task)
              return (
                <TaskRow
                  key={taskRowKey(task)}
                  task={task}
                  showType={activeTab === 'all'}
                  issueLink={issueLinkOf(task)}
                  inputRequest={inputRequestOf(task)}
                  canRequestInput={canRequestInput}
                  onRequestInput={setRequestInputTarget}
                  canManageIssues={canManageIssues}
                  isCreatingIssue={target !== null && bulk.isBusy(issueAction, target)}
                  isCreateDisabled={isRunning}
                  actionError={target && bulk.errorOf(actions, target, taskRowKey(task))}
                  onCreateIssue={() => target && bulk.runOne(issueAction, target, taskRowKey(task))}
                  selection={selectionOf(task)}
                  onUnlink={(link, title) => setUnlinkTarget({ link, title })}
                />
              )
            })}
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
