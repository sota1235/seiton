'use client'

import { Loader2 } from 'lucide-react'
import { Dialog } from '@/components/dialog'

export type UnlinkConfirmDialogProps = {
  open: boolean
  locationIdentifier: string
  isUnlinking: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function UnlinkConfirmDialog({
  open,
  locationIdentifier,
  isUnlinking,
  onConfirm,
  onCancel,
}: UnlinkConfirmDialogProps) {
  return (
    <Dialog open={open} onClose={onCancel} className="max-w-md">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-2">紐付けを解除しますか？</h3>
        <p className="text-sm text-gray-600 mb-6 break-all">
          <span className="font-medium">{locationIdentifier}</span> との紐付けを解除します。
        </p>
        <div className="flex items-center gap-2 justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={isUnlinking}
            className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isUnlinking}
            className="text-sm px-4 py-2 rounded bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50"
          >
            {isUnlinking ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                解除中...
              </span>
            ) : (
              '解除する'
            )}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
