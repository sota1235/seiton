'use client'

import { ConfirmDialog } from '@/components/confirm-dialog'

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
    <ConfirmDialog
      open={open}
      title="Credential をアーカイブしますか？"
      error={error}
      confirmLabel="アーカイブする"
      busyLabel="アーカイブ中..."
      isBusy={isDeleting}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <p className="text-sm text-muted-foreground mb-1">
        <span className="font-medium text-foreground">{serviceName}</span> をアーカイブします。
      </p>
      <p className="text-sm text-muted-foreground mb-6">
        アーカイブすると一覧のデフォルト表示から外れます。Location との紐付けは保持され、あとから復元できます。
      </p>
    </ConfirmDialog>
  )
}
