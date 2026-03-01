'use client'

import { Loader2 } from 'lucide-react'

export type UnlinkConfirmDialogProps = {
  locationIdentifier: string
  isUnlinking: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function UnlinkConfirmDialog({
  locationIdentifier,
  isUnlinking,
  onConfirm,
  onCancel,
}: UnlinkConfirmDialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onCancel} />
      <div className="relative bg-white rounded-lg shadow-lg p-6 max-w-md w-full mx-4">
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
    </div>
  )
}
