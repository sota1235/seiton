'use client'

import { Loader2 } from 'lucide-react'
import { Dialog } from '@/components/dialog'

export type DeleteConfirmDialogProps = {
  open: boolean
  serviceName: string
  isDeleting: boolean
  /** アーカイブ失敗時の理由（発行元でまだ有効等）。ダイアログ内に表示する */
  error?: string | null
  onConfirm: () => void
  onCancel: () => void
}

export function DeleteConfirmDialog({
  open,
  serviceName,
  isDeleting,
  error = null,
  onConfirm,
  onCancel,
}: DeleteConfirmDialogProps) {
  return (
    <Dialog open={open} onClose={onCancel} className="max-w-md">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-2">Credential をアーカイブしますか？</h3>
        <p className="text-sm text-gray-600 mb-1">
          <span className="font-medium">{serviceName}</span> をアーカイブします。
        </p>
        <p className="text-sm text-gray-500 mb-6">
          アーカイブすると一覧のデフォルト表示から外れます。Location との紐付けは保持され、あとから復元できます。
        </p>
        {error && (
          <p className="text-sm text-red-600 border border-red-200 bg-red-50 rounded px-3 py-2 mb-4">
            {error}
          </p>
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
