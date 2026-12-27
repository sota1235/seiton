'use client'

import { useCallback, useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { IconButton } from './ui/button'

export type DialogProps = {
  open: boolean
  /**
   * 閉じる操作（ESC・ヘッダーの ×）で呼ばれる。
   * 内部状態のリセットが必要な場合は、呼び出し側でリセットしてから閉じる関数を渡す
   */
  onClose: () => void
  /** ヘッダーに表示する見出し。省略した場合はヘッダー自体を描画しない */
  title?: React.ReactNode
  /** ダイアログの幅などを上書きする（既定は max-w-md） */
  className?: string
  /** 中身。読み込み前など空のまま開くケースがあるため任意 */
  children?: React.ReactNode
}

/**
 * モーダルダイアログの共通ガワ。
 *
 * `open` と `<dialog>` の状態の同期、ESC の扱いは各ダイアログで同じ実装が
 * 必要になるため、ここに集約する。特に ESC は既定では onClose を経由せずに
 * 閉じてしまい、呼び出し側の open state と食い違うため cancel を横取りしている
 */
export function Dialog({ open, onClose, title, className = 'max-w-md', children }: DialogProps) {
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
    onClose()
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  return (
    <dialog ref={dialogRef} className={`bg-background rounded-lg shadow-xl w-[calc(100%-2rem)] ${className}`}>
      {title && (
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h3 className="text-sm font-semibold">{title}</h3>
          <IconButton label="閉じる" icon={<X />} onClick={onClose} className="-my-1.5 -mr-2" />
        </div>
      )}
      {children}
    </dialog>
  )
}
