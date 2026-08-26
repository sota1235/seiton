'use client'

import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { MarkdownContent } from '@/components/markdown-content'

export type NoteBodySectionProps = {
  body: string | null
  /** 成功時 true を返す。失敗時は編集モードと入力を保持する */
  onSave: (body: string | null) => Promise<boolean>
  isSaving: boolean
}

export function NoteBodySection({ body, onSave, isSaving }: NoteBodySectionProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [isPreviewing, setIsPreviewing] = useState(false)

  function startEdit() {
    setDraft(body ?? '')
    setIsPreviewing(false)
    setIsEditing(true)
  }

  async function handleSave() {
    const ok = await onSave(draft.trim() ? draft : null)
    if (ok) setIsEditing(false)
  }

  return (
    <div className="border rounded-lg p-4 bg-white" data-testid="note-body-section">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-gray-900">メモ</h3>
        {!isEditing && (
          <button
            onClick={startEdit}
            className="flex items-center gap-1 text-xs px-2.5 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            <Pencil className="w-3 h-3" />
            編集
          </button>
        )}
      </div>

      {isEditing ? (
        <div className="space-y-2">
          <div className="flex items-center gap-1" role="tablist">
            <button
              role="tab"
              id="note-body-tab-edit"
              aria-selected={!isPreviewing}
              onClick={() => setIsPreviewing(false)}
              className={`text-xs px-2.5 py-1 rounded border transition-colors ${
                isPreviewing
                  ? 'border-transparent text-gray-500 hover:bg-gray-50'
                  : 'border-gray-200 bg-gray-50 text-gray-900 font-medium'
              }`}
            >
              編集
            </button>
            <button
              role="tab"
              id="note-body-tab-preview"
              aria-selected={isPreviewing}
              onClick={() => setIsPreviewing(true)}
              className={`text-xs px-2.5 py-1 rounded border transition-colors ${
                isPreviewing
                  ? 'border-gray-200 bg-gray-50 text-gray-900 font-medium'
                  : 'border-transparent text-gray-500 hover:bg-gray-50'
              }`}
            >
              プレビュー
            </button>
            <span className="ml-auto text-xs text-gray-400">Markdown で記述できます</span>
          </div>

          <div
            role="tabpanel"
            aria-labelledby={isPreviewing ? 'note-body-tab-preview' : 'note-body-tab-edit'}
          >
            {isPreviewing ? (
              <div className="min-h-[13rem] border rounded-md px-3 py-2">
                {draft.trim() ? (
                  <MarkdownContent source={draft} />
                ) : (
                  <p className="text-sm text-gray-400">プレビューする内容がありません。</p>
                )}
              </div>
            ) : (
              <textarea
                maxLength={5000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="w-full text-sm border rounded-md px-3 py-2 bg-white text-gray-700 font-mono"
                rows={10}
                placeholder={'## 概要\nこのノートが束ねるキーの説明や Revoke 手順などを記録できます。'}
              />
            )}
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs text-gray-400">{draft.length} / 5000</span>
            <div className="flex gap-2">
              <button
                onClick={() => setIsEditing(false)}
                className="text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
              >
                キャンセル
              </button>
              <button
                onClick={handleSave}
                disabled={isSaving}
                className="text-sm px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
              >
                {isSaving ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        </div>
      ) : body ? (
        <MarkdownContent source={body} />
      ) : (
        <p className="text-sm text-gray-400">
          メモはまだありません。運用手順や背景情報を記録できます。
        </p>
      )}
    </div>
  )
}
