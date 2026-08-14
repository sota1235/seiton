'use client'

import { useEffect, useRef, useCallback } from 'react'
import { Loader2 } from 'lucide-react'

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
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      if (!dialog.open) dialog.showModal()
    } else {
      if (dialog.open) dialog.close()
    }
  }, [open])

  const handleCancel = useCallback((e: Event) => {
    e.preventDefault()
    onCancel()
  }, [onCancel])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-lg max-w-md w-full">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-2">Location を削除しますか？</h3>
        <p className="text-sm text-gray-600 mb-1">
          <span className="font-mono font-medium break-all">{identifier}</span> を削除します。
        </p>
        <p className="text-sm text-gray-500 mb-6">
          この操作により、Credential との紐付けが解除されます。この操作は元に戻せません。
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
                削除中...
              </span>
            ) : (
              '削除する'
            )}
          </button>
        </div>
      </div>
    </dialog>
  )
}
