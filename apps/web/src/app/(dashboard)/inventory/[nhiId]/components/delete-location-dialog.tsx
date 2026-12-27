'use client'

import { ConfirmDialog } from '@/components/confirm-dialog'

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
    <ConfirmDialog
      open={open}
      title="Location をアーカイブしますか？"
      error={error}
      confirmLabel="アーカイブする"
      busyLabel="アーカイブ中..."
      isBusy={isDeleting}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <p className="text-sm text-muted-foreground mb-1">
        <span className="font-mono font-medium text-foreground break-all">{identifier}</span> をアーカイブします。
      </p>
      <p className="text-sm text-muted-foreground mb-6">
        アーカイブすると一覧のデフォルト表示から外れます。Credential との紐付けは保持され、あとから復元できます。
      </p>
    </ConfirmDialog>
  )
}
