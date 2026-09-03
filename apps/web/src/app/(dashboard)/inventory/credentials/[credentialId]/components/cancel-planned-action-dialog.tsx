'use client'

import { Loader2 } from 'lucide-react'
import { Dialog } from '@/components/dialog'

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
    <Dialog open={open} onClose={onCancel} className="max-w-md">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-2">廃止予定を取り消しますか？</h3>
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
        <div className="flex items-center gap-2 justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            {isSubmitting ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                取り消し中...
              </span>
            ) : (
              '廃止予定を取り消す'
            )}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
