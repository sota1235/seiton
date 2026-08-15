'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { Loader2, X } from 'lucide-react'

export const NOTE_CATEGORY_OPTIONS = [
  { value: 'system', label: 'システム' },
  { value: 'project', label: 'プロジェクト' },
  { value: 'team', label: 'チーム' },
  { value: 'audit', label: '監査' },
  { value: 'other', label: 'その他' },
] as const

export type NoteTemplateOption = {
  id: string
  name: string
  body: string
}

export type CreateNoteInput = {
  title: string
  description: string
  category: string
  body: string
}

export type CreateNoteDialogProps = {
  open: boolean
  templates: NoteTemplateOption[]
  onClose: () => void
  /** 成功時 true を返す。失敗時は入力を保持したまま Dialog を開いておく */
  onSubmit: (data: CreateNoteInput) => Promise<boolean>
  isSubmitting: boolean
  /** フォーム下部の注記。呼び出し元の文脈に合わせて差し替えられる */
  footnote?: string
}

export function CreateNoteDialog({
  open, templates, onClose, onSubmit, isSubmitting,
  footnote = 'Credential の紐付けは作成後の詳細画面から行えます。',
}: CreateNoteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('other')
  const [templateId, setTemplateId] = useState('')
  const [body, setBody] = useState('')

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

  function handleTemplateChange(nextTemplateId: string) {
    const template = templates.find((t) => t.id === nextTemplateId)
    // 手入力済みのメモをテンプレートで上書きする前に確認する
    if (template && body.trim() && body !== templates.find((t) => t.id === templateId)?.body) {
      if (!confirm('入力中のメモをテンプレートの内容で置き換えますか?')) return
    }
    setTemplateId(nextTemplateId)
    if (template) setBody(template.body)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const ok = await onSubmit({ title, description, category, body })
    // 失敗時（409 やネットワークエラー）は入力を消さない
    if (!ok) return
    setTitle('')
    setDescription('')
    setCategory('other')
    setTemplateId('')
    setBody('')
  }

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-lg">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">ノートを作成</h3>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-600 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            タイトル <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            placeholder="例: 決済基盤"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">説明</label>
            <input
              type="text"
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
              placeholder="一行要約（任意）"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">カテゴリ</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
            >
              {NOTE_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-medium text-gray-600">メモ</label>
            <select
              value={templateId}
              onChange={(e) => handleTemplateChange(e.target.value)}
              className="text-xs border rounded-md px-2 py-1 bg-white text-gray-600"
            >
              <option value="">テンプレートを選択...</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <textarea
            maxLength={5000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-2 bg-white text-gray-700 font-mono"
            rows={8}
            placeholder={'## 概要\nこのノートが束ねるキーの説明や Revoke 手順などを記録できます。'}
          />
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Markdown で記述できます</span>
            <span>{body.length} / 5000</span>
          </div>
        </div>

        <p className="text-xs text-gray-400">
          {footnote}
        </p>

        <div className="flex items-center gap-2 justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={isSubmitting || !title.trim()}
            className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            {isSubmitting ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                作成中...
              </span>
            ) : (
              '作成する'
            )}
          </button>
        </div>
      </form>
    </dialog>
  )
}
