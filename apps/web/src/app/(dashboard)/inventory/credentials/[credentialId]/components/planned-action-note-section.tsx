'use client'

import { ArchiveX } from 'lucide-react'

export type PlannedActionNoteSectionProps = {
  /** null = メモ未登録（登録を促す表示にする） */
  note: string | null
  onEdit: () => void
}

/** 廃止予定の宣言中に、理由メモを表示・編集導線を出すセクション */
export function PlannedActionNoteSection({ note, onEdit }: PlannedActionNoteSectionProps) {
  return (
    <section className="border border-orange-200 bg-orange-50 rounded-lg p-4 mb-6" data-testid="planned-action-note">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-orange-800 mb-1">
            <ArchiveX className="w-4 h-4 shrink-0" />
            廃止予定
          </p>
          {note ? (
            <p className="text-sm text-gray-700 whitespace-pre-wrap">{note}</p>
          ) : (
            <p className="text-sm text-gray-500">メモは登録されていません。</p>
          )}
        </div>
        <button
          type="button"
          onClick={onEdit}
          className="shrink-0 text-xs px-3 py-1.5 rounded border border-orange-200 text-orange-700 hover:bg-orange-100 transition-colors"
        >
          メモを編集
        </button>
      </div>
    </section>
  )
}
