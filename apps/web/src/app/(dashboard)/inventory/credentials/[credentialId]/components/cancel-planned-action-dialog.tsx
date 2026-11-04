'use client'

import { ConfirmDialog } from '@/components/confirm-dialog'

export type CancelPlannedActionDialogProps = {
  open: boolean
  /** 現在のメモ。取り消しで削除されることを警告するために表示する */
  note: string | null
  isSubmitting: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** 廃止予定の取り消し確認。メモが削除されること（変更履歴には残ること）を警告する */
export function CancelPlannedActionDialog({
  open,
  note,
  isSubmitting,
  onConfirm,
  onCancel,
}: CancelPlannedActionDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      title="廃止予定を取り消しますか？"
      confirmLabel="廃止予定を取り消す"
      busyLabel="取り消し中..."
      isBusy={isSubmitting}
      variant="primary"
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <p className="text-sm text-gray-500 mb-4">
        稼働中の扱いに戻り、督促タスクからも消えます。
      </p>
      {note && (
        <div className="text-sm border border-amber-200 bg-amber-50 rounded-md px-3 py-2 mb-4">
          <p className="text-amber-700 mb-1">
            取り消すと以下のメモは削除されます（変更履歴には残ります）。
          </p>
          <p className="text-gray-700 whitespace-pre-wrap">{note}</p>
        </div>
      )}
    </ConfirmDialog>
  )
}
