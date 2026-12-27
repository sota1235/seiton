'use client'

import { Button } from './ui/button'

const SUBMIT_VARIANT = {
  primary: 'primary',
  danger: 'dangerSolid',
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
  variant?: keyof typeof SUBMIT_VARIANT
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
      <Button onClick={onCancel} disabled={cancelDisabled}>
        キャンセル
      </Button>
      <Button
        type={onSubmit ? 'button' : 'submit'}
        variant={SUBMIT_VARIANT[variant]}
        onClick={onSubmit}
        disabled={disabled}
        busy={isSubmitting}
        busyLabel={busyLabel}
      >
        {submitLabel}
      </Button>
    </div>
  )
}
