'use client'

import { Button } from '@/components/ui/button'

export type PlannedActionNoteSectionProps = {
  /** null = メモ未登録（登録を促す表示にする） */
  note: string | null
  onEdit: () => void
}

/** 廃止予定の宣言中に、理由メモを表示・編集導線を出すセクション */
export function PlannedActionNoteSection({ note, onEdit }: PlannedActionNoteSectionProps) {
  return (
    <section
      className="mb-6 flex items-start justify-between gap-3 rounded-lg border border-warning-border bg-warning-subtle p-4"
      data-testid="planned-action-note"
    >
      <div className="min-w-0 text-sm">
        <h3 className="mb-1 font-semibold text-warning">廃止予定のメモ</h3>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{note ?? 'メモは登録されていません。'}</p>
      </div>
      <Button size="sm" onClick={onEdit}>
        メモを編集
      </Button>
    </section>
  )
}
