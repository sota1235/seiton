'use client'

import { Loader2 } from 'lucide-react'

const SUBMIT_VARIANT_CLASS = {
  primary: 'bg-gray-900 hover:bg-gray-700',
  danger: 'bg-red-600 hover:bg-red-700',
  warning: 'bg-orange-600 hover:bg-orange-700',
} as const

export type FormFooterProps = {
  /** キャンセルボタンの動作（ダイアログを閉じる等） */
  onCancel: () => void
  /** 送信ボタンの文言（例: 作成する / アーカイブする） */
  submitLabel: React.ReactNode
  /** 送信中にスピナーと併せて表示する文言（例: 作成中...） */
  busyLabel: string
  /** 送信中。送信ボタンを無効化しスピナーを出す */
  isSubmitting: boolean
  /** 送信ボタンを追加で無効化する条件（必須項目の未入力など） */
  disabled?: boolean
  /** 送信中にキャンセルも無効化する（確認ダイアログで二重操作を防ぐ） */
  cancelDisabled?: boolean
  /** 送信ボタンの色。既定は黒（primary）、破壊的操作は danger */
  variant?: keyof typeof SUBMIT_VARIANT_CLASS
  /**
   * 送信ボタンのクリック処理。`<form>` 内で `type="submit"` として使う場合は省略し、
   * 確認ダイアログのように form を持たない場合に指定する
   */
  onSubmit?: () => void
  /** 外側の余白などを上書きする（例: `pt-2`） */
  className?: string
}

/**
 * ダイアログ・フォーム共通の「キャンセル / 送信」ボタン行。
 * 送信中のスピナー表示と無効化の扱いを 1 箇所にまとめる。
 */
export function FormFooter({
  onCancel,
  submitLabel,
  busyLabel,
  isSubmitting,
  disabled = false,
  cancelDisabled = false,
  variant = 'primary',
  onSubmit,
  className = '',
}: FormFooterProps) {
  return (
    <div className={`flex items-center gap-2 justify-end ${className}`}>
      <button
        type="button"
        onClick={onCancel}
        disabled={cancelDisabled}
        className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50"
      >
        キャンセル
      </button>
      <button
        type={onSubmit ? 'button' : 'submit'}
        onClick={onSubmit}
        disabled={isSubmitting || disabled}
        className={`text-sm px-4 py-2 rounded text-white transition-colors disabled:opacity-50 ${SUBMIT_VARIANT_CLASS[variant]}`}
      >
        {isSubmitting ? (
          <span className="flex items-center gap-1.5">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            {busyLabel}
          </span>
        ) : (
          submitLabel
        )}
      </button>
    </div>
  )
}
