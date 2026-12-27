'use client'

import { useState } from 'react'
import type { IssueLinkSummary } from '@seiton/db'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { apiErrorMessage } from '@/lib/api-error'

/** Issue の紐付けを解除する確認ダイアログ。target が null の間は閉じている */
export function UnlinkIssueDialog({
  target,
  onClose,
  onUnlinked,
}: {
  target: { link: IssueLinkSummary; title: string } | null
  onClose: () => void
  onUnlinked: (link: IssueLinkSummary) => void
}) {
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function close() {
    setError(null)
    onClose()
  }

  async function unlink(link: IssueLinkSummary) {
    setIsBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/issue-links/${link.id}`, { method: 'DELETE' })
      if (!res.ok) {
        setError(await apiErrorMessage(res, '紐付けの解除に失敗しました'))
        return
      }
      onUnlinked(link)
      close()
    } catch {
      setError('紐付けの解除に失敗しました')
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <ConfirmDialog
      open={target !== null}
      title="Issue の紐付けを解除しますか？"
      error={error}
      confirmLabel="解除する"
      busyLabel="解除中..."
      isBusy={isBusy}
      onConfirm={() => target && unlink(target.link)}
      onCancel={close}
    >
      <p className="mb-4 text-sm [overflow-wrap:anywhere]">
        「{target?.title}」と Issue #{target?.link.number} の紐付けを解除します。GitHub の Issue は閉じずに残ります。
      </p>
    </ConfirmDialog>
  )
}
