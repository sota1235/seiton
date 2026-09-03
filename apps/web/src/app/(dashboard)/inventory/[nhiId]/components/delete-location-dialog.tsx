'use client'

import { Loader2 } from 'lucide-react'
import { Dialog } from '@/components/dialog'

export type DeleteLocationDialogProps = {
  open: boolean
  identifier: string
  isDeleting: boolean
  /** 削除に失敗した場合のメッセージ。指定するとダイアログ内に表示する */
  error?: string | null
  onConfirm: () => void
  onCancel: () => void
}

export function DeleteLocationDialog({
  open,
  identifier,
  isDeleting,
  error,
  onConfirm,
  onCancel,
}: DeleteLocationDialogProps) {
  return (
    <Dialog open={open} onClose={onCancel} className="max-w-md">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-2">Location をアーカイブしますか？</h3>
        <p className="text-sm text-gray-600 mb-1">
          <span className="font-mono font-medium break-all">{identifier}</span> をアーカイブします。
        </p>
        <p className="text-sm text-gray-500 mb-6">
          アーカイブすると一覧のデフォルト表示から外れます。Credential との紐付けは保持され、あとから復元できます。
        </p>
        {error && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2 mb-4">
            {error}
          </div>
        )}
        <div className="flex items-center gap-2 justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting}
            className="text-sm px-4 py-2 rounded bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50"
          >
            {isDeleting ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                アーカイブ中...
              </span>
            ) : (
              'アーカイブする'
            )}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
