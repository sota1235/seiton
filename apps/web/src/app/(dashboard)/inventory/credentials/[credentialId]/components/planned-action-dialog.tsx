'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Dialog } from '@/components/dialog'
import { InlineCodeText } from '@/components/inline-code-text'

export type RevocationGuide = {
  url: string | null
  text: string | null
}

export type PlannedActionDialogProps = {
  open: boolean
  serviceName: string
  keyTypeName: string
  /** プリセットキータイプの廃止方法ガイド。カスタムキータイプは null */
  revocationGuide: RevocationGuide | null
  /** 'declare' = 廃止予定にする / 'edit' = メモの編集（宣言済み） */
  mode: 'declare' | 'edit'
  /** 編集時の現在のメモ */
  initialNote: string
  isSubmitting: boolean
  onSubmit: (note: string) => void
  onCancel: () => void
}

/** 廃止予定の宣言・メモ編集ダイアログ（spec-inventory-lifecycle.md §3.2） */
export function PlannedActionDialog({
  open,
  serviceName,
  keyTypeName,
  revocationGuide,
  mode,
  initialNote,
  isSubmitting,
  onSubmit,
  onCancel,
}: PlannedActionDialogProps) {
  // 前回の入力を持ち越さないよう、呼び出し側が open のたびに key を変えて再マウントする
  const [note, setNote] = useState(initialNote)

  return (
    <Dialog open={open} onClose={onCancel} className="max-w-md">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-2">
          {mode === 'declare' ? '廃止予定にしますか？' : '廃止予定のメモを編集'}
        </h3>
        {mode === 'declare' && (
          <p className="text-sm text-gray-500 mb-4">
            <span className="font-medium text-gray-700">{serviceName} / {keyTypeName}</span>{' '}
            を廃止予定にします。台帳上の予約であり、発行元での失効を検知するまで督促タスクに表示されます。
          </p>
        )}

        <label className="block text-sm text-gray-700 mb-1" htmlFor="planned-action-note">
          メモ（任意）
        </label>
        <textarea
          id="planned-action-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={3}
          placeholder="なぜ廃止するのか、いつまでに失効させるか等を残せます"
          className="w-full text-sm border border-gray-200 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-200 mb-4"
        />

        {revocationGuide && (
          <div className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-md px-3 py-2 mb-4">
            <p className="font-medium text-gray-700 mb-1">このキーの廃止方法</p>
            {revocationGuide.text && (
              <p>
                <InlineCodeText className="whitespace-pre-wrap" text={revocationGuide.text} />
              </p>
            )}
            {revocationGuide.url && (
              <a
                href={revocationGuide.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block mt-1 text-blue-600 hover:text-blue-800 hover:underline"
              >
                公式ドキュメントを開く ↗
              </a>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={() => onSubmit(note)}
            disabled={isSubmitting}
            className="text-sm px-4 py-2 rounded bg-orange-600 text-white hover:bg-orange-700 transition-colors disabled:opacity-50"
          >
            {isSubmitting ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                保存中...
              </span>
            ) : mode === 'declare' ? (
              '廃止予定にする'
            ) : (
              '保存する'
            )}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
