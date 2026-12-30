import type { IssueLinkSummary } from '@seiton/db'
import { apiErrorMessage } from '@/lib/api-error'
import type { BulkAction } from '@/lib/bulk-action'
import { creatableIssueSubject, taskRowKey } from './components/task-row'
import type { TaskTarget } from './task-targets'

/** GitHub は、短い間に続けて Issue を作ると制限するため、1 秒以上空けるよう求めている */
const CREATE_INTERVAL_MS = 1000

const CREATE_FAILED = 'Issue の作成に失敗しました'

export function createIssueAction(options: {
  issueLinkOf: (target: TaskTarget) => IssueLinkSummary | null
  onCreated: (link: IssueLinkSummary) => void
}): BulkAction<TaskTarget> {
  return {
    id: 'create-issue',
    label: (count) => `${count} 件の Issue を作成`,
    runningLabel: 'Issue を作成中...',
    failedMessage: (count) => `${count} 件の Issue を作成できませんでした`,
    intervalMs: CREATE_INTERVAL_MS,
    rowKeyOf: (target) => {
      const task = target.tasks.find((row) => creatableIssueSubject(row, options.issueLinkOf(target)))
      return task ? taskRowKey(task) : null
    },
    run: async ({ subject }) => {
      try {
        const res = await fetch('/api/issue-links', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subjectType: subject.type, subjectId: subject.id }),
        })
        if (!res.ok) {
          // 404 と 409 はその対象だけの問題。ほかは接続や GitHub の問題で、続けても失敗する
          const status = res.status === 404 || res.status === 409 ? 'failed' : 'halt'
          return { status, message: await apiErrorMessage(res, CREATE_FAILED) }
        }
        const data = (await res.json()) as { issueLink: IssueLinkSummary }
        options.onCreated(data.issueLink)
        return { status: 'done' }
      } catch {
        return { status: 'halt', message: CREATE_FAILED }
      }
    },
  }
}
