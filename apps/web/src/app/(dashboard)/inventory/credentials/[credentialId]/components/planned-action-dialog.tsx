'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { ExternalLink } from '@/components/external-link'
import { FormFooter } from '@/components/form-footer'
import { InlineCodeText } from '@/components/inline-code-text'
import { Field, Textarea } from '@/components/ui/field'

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
        <h3 className="text-lg font-semibold mb-2">
          {mode === 'declare' ? '廃止予定にしますか？' : '廃止予定のメモを編集'}
        </h3>
        {mode === 'declare' && (
          <p className="text-sm text-muted-foreground mb-4">
            <span className="font-medium text-foreground">{serviceName} / {keyTypeName}</span>{' '}
            を廃止予定にします。台帳上の予約であり、発行元での失効を検知するまで督促タスクに表示されます。
          </p>
        )}

        <div className="mb-4">
          <Field htmlFor="planned-action-note" label="メモ（任意）">
            <Textarea
              id="planned-action-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="なぜ廃止するのか、いつまでに失効させるか等を残せます"
            />
          </Field>
        </div>

        {revocationGuide && (
          <div className="text-xs text-muted-foreground bg-muted rounded-md px-3 py-2 mb-4">
            <p className="font-medium text-foreground mb-1">このキーの廃止方法</p>
            {revocationGuide.text && (
              <p>
                <InlineCodeText className="whitespace-pre-wrap" text={revocationGuide.text} />
              </p>
            )}
            {revocationGuide.url && (
              <ExternalLink href={revocationGuide.url} className="mt-1">
                公式ドキュメントを開く
              </ExternalLink>
            )}
          </div>
        )}

        <FormFooter
          onCancel={onCancel}
          onSubmit={() => onSubmit(note)}
          submitLabel={mode === 'declare' ? '廃止予定にする' : '保存する'}
          busyLabel="保存中..."
          isSubmitting={isSubmitting}
          cancelDisabled={isSubmitting}
        />
      </div>
    </Dialog>
  )
}
