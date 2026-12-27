'use client'

import { ConfirmDialog } from '@/components/confirm-dialog'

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
    <ConfirmDialog
      open={open}
      title="紐付けを解除しますか？"
      confirmLabel="解除する"
      busyLabel="解除中..."
      isBusy={isUnlinking}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <p className="text-sm text-muted-foreground mb-6 break-all">
        <span className="font-medium text-foreground">{locationIdentifier}</span> との紐付けを解除します。
      </p>
    </ConfirmDialog>
  )
}
