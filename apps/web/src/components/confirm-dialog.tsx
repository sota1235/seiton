'use client'

import { Dialog } from './dialog'
import { ErrorBanner } from './error-banner'
import { FormFooter, type FormFooterProps } from './form-footer'

export type ConfirmDialogProps = {
  open: boolean
  /** 見出し（例: Credential をアーカイブしますか？） */
  title: string
  /** 見出しの下に表示する説明。対象名の強調や補足の段落をそのまま渡す */
  children: React.ReactNode
  /** 実行に失敗したときの理由。指定するとボタンの上に表示する */
  error?: string | null
  confirmLabel: string
  busyLabel: string
  /** 実行中。両方のボタンを無効化しスピナーを出す */
  isBusy: boolean
  /** 確認ボタンの色。既定は破壊的操作向けの danger */
  variant?: FormFooterProps['variant']
  onConfirm: () => void
  onCancel: () => void
}

/**
 * 「〜しますか？」型の確認ダイアログの共通ガワ。
 * 見出し・説明・失敗理由・ボタン行の配置を揃え、各ダイアログは文言だけを持つ。
 */
export function ConfirmDialog({
  open,
  title,
  children,
  error = null,
  confirmLabel,
  busyLabel,
  isBusy,
  variant = 'danger',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} onClose={onCancel} className="max-w-md">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-2">{title}</h3>
        {children}
        {error && <ErrorBanner message={error} className="mb-4" />}
        <FormFooter
          onCancel={onCancel}
          onSubmit={onConfirm}
          submitLabel={confirmLabel}
          busyLabel={busyLabel}
          isSubmitting={isBusy}
          cancelDisabled={isBusy}
          variant={variant}
        />
      </div>
    </Dialog>
  )
}
