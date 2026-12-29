import { useEffect, useRef, useState } from 'react'
import type { IssueLinkSummary, IssueSubject } from '@seiton/db'
import { apiErrorMessage } from '@/lib/api-error'
import { runInOrder, type RunResult } from '@/lib/run-in-order'

/** GitHub は、短い間に続けて Issue を作ると制限するため、1 秒以上空けるよう求めている */
const CREATE_INTERVAL_MS = 1000

const CREATE_FAILED = 'Issue の作成に失敗しました'

export const subjectKey = ({ type, id }: IssueSubject) => `${type}:${id}`

/** 作成する対象と、失敗した理由を出す行 */
export type IssueTarget = { subject: IssueSubject; rowKey: string }

/** Task から Issue を作る。1 件ずつの作成と、選んだものをまとめて作る処理で共用する */
export function useIssueCreation(onCreated: (link: IssueLinkSummary) => void) {
  const [creating, setCreating] = useState<string[]>([])
  const [errors, setErrors] = useState<{ rowKey: string; subject: string; message: string }[]>([])
  const [progress, setProgress] = useState<{ finished: number; total: number } | null>(null)
  const [bulkError, setBulkError] = useState<string | null>(null)
  const [isStopping, setIsStopping] = useState(false)
  const stoppedRef = useRef(false)

  // 画面を離れたら、見えないところで作り続けない
  useEffect(() => {
    stoppedRef.current = false
    return () => {
      stoppedRef.current = true
    }
  }, [])

  async function createIssue({ subject, rowKey }: IssueTarget): Promise<RunResult> {
    const key = subjectKey(subject)
    const fail = (message: string) => setErrors((prev) => [...prev, { rowKey, subject: key, message }])
    setCreating((keys) => [...keys, key])
    // 同じ対象の別の行に残っている失敗も、やり直したら古い
    setErrors((prev) => prev.filter((error) => error.subject !== key))
    try {
      const res = await fetch('/api/issue-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subjectType: subject.type, subjectId: subject.id }),
      })
      if (!res.ok) {
        fail(await apiErrorMessage(res, CREATE_FAILED))
        // 404 と 409 はその対象だけの問題。ほかは接続や GitHub の問題で、続けても失敗する
        return res.status === 404 || res.status === 409 ? 'failed' : 'halt'
      }
      const data = (await res.json()) as { issueLink: IssueLinkSummary }
      onCreated(data.issueLink)
      return 'done'
    } catch {
      fail(CREATE_FAILED)
      return 'halt'
    } finally {
      setCreating((keys) => keys.filter((creatingKey) => creatingKey !== key))
    }
  }

  async function createIssues(targets: IssueTarget[]) {
    stoppedRef.current = false
    setIsStopping(false)
    setBulkError(null)
    setProgress({ finished: 0, total: targets.length })
    const { failed, halted } = await runInOrder(targets, createIssue, {
      intervalMs: CREATE_INTERVAL_MS,
      isStopped: () => stoppedRef.current,
      onProgress: (finished) => setProgress({ finished, total: targets.length }),
    })
    setProgress(null)
    if (halted) {
      setBulkError('Issue を作成できなかったため、途中で止めました。理由は一覧の行に表示しています。残りは選択したままです')
    } else if (failed > 0) {
      setBulkError(`${failed} 件の Issue を作成できませんでした。理由は一覧の行に表示しています`)
    }
  }

  return {
    creating,
    /** その行で作成できなかった理由 */
    errorOf: (rowKey: string) => errors.find((error) => error.rowKey === rowKey)?.message ?? null,
    /** まとめて作成している間だけ入る */
    progress,
    bulkError,
    isStopping,
    createIssue,
    createIssues,
    stop: () => {
      stoppedRef.current = true
      setIsStopping(true)
    },
    clearBulkError: () => setBulkError(null),
  }
}
