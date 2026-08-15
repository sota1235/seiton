'use client'

import { Loader2 } from 'lucide-react'
import { Dialog } from '@/components/dialog'

export type DeleteConfirmDialogProps = {
  open: boolean
  serviceName: string
  isDeleting: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function DeleteConfirmDialog({
  open,
  serviceName,
  isDeleting,
  onConfirm,
  onCancel,
}: DeleteConfirmDialogProps) {
  return (
    <Dialog open={open} onClose={onCancel} className="max-w-md">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-2">Credential を削除しますか？</h3>
        <p className="text-sm text-gray-600 mb-1">
          <span className="font-medium">{serviceName}</span> を削除（無効化）します。
        </p>
        <p className="text-sm text-gray-500 mb-6">
          この操作により、紐付けされた Location との関連が解除され、未対応のリスクが解決済みになります。この操作は元に戻せません。
        </p>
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
                削除中...
              </span>
            ) : (
              '削除する'
            )}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
