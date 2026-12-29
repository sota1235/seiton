'use client'

import { ConfirmDialog } from '@/components/confirm-dialog'

export type UndoReplacementDialogProps = {
  open: boolean
  isSubmitting: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** 入れ替えの記録を取り消す確認。引き継いだ内容は戻らないことを伝える */
export function UndoReplacementDialog({ open, isSubmitting, onConfirm, onCancel }: UndoReplacementDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      title="入れ替えの記録を取り消しますか？"
      confirmLabel="記録を取り消す"
      busyLabel="取り消し中..."
      isBusy={isSubmitting}
      variant="primary"
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <p className="mb-4 text-sm text-muted-foreground">
        2 つのキーのつながりだけを消します。新しいキーに引き継いだ内容と、古いキーの廃止予定は元に戻りません。
      </p>
    </ConfirmDialog>
  )
}
