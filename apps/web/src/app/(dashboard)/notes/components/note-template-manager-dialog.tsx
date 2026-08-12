'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { NoteTemplateOption } from './create-note-dialog'

export type NoteTemplateManagerDialogProps = {
  open: boolean
  templates: NoteTemplateOption[]
  onClose: () => void
  onCreate: (data: { name: string; body: string }) => Promise<void>
  onUpdate: (templateId: string, data: { name: string; body: string }) => Promise<void>
  onDelete: (templateId: string) => Promise<void>
  isSubmitting: boolean
}

export function NoteTemplateManagerDialog({
  open, templates, onClose, onCreate, onUpdate, onDelete, isSubmitting,
}: NoteTemplateManagerDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  // 'new' = 新規作成フォーム、それ以外 = 編集中のテンプレート ID
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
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

  const handleClose = useCallback(() => {
    setEditingId(null)
    setName('')
    setBody('')
    onClose()
  }, [onClose])

  const handleCancel = useCallback((e: Event) => {
    e.preventDefault()
    handleClose()
  }, [handleClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  function startCreate() {
    setEditingId('new')
    setName('')
    setBody('')
  }

  function startEdit(template: NoteTemplateOption) {
    setEditingId(template.id)
    setName(template.name)
    setBody(template.body)
  }

  async function handleSave() {
    if (!name.trim()) return
    if (editingId === 'new') {
      await onCreate({ name, body })
    } else if (editingId) {
      await onUpdate(editingId, { name, body })
    }
    setEditingId(null)
    setName('')
    setBody('')
  }

  async function handleDelete(template: NoteTemplateOption) {
    if (!confirm(`テンプレート「${template.name}」を削除しますか?`)) return
    await onDelete(template.id)
  }

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-lg">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">メモテンプレートの管理</h3>
        <button
          onClick={handleClose}
          className="text-gray-400 hover:text-gray-600 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-3">
        {editingId === null ? (
          <>
            <ul className="divide-y border rounded-md">
              {templates.map((template) => (
                <li key={template.id} className="flex items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-900">
                      {template.name}
                      {template.isPreset && (
                        <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">
                          プリセット
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-gray-400 truncate">
                      {template.body.split('\n')[0] || '（空）'}
                    </p>
                  </div>
                  {!template.isPreset && (
                    <>
                      <button
                        onClick={() => startEdit(template)}
                        title="編集"
                        className="text-gray-400 hover:text-gray-600 transition-colors shrink-0"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(template)}
                        disabled={isSubmitting}
                        title="削除"
                        className="text-gray-400 hover:text-red-500 transition-colors disabled:opacity-50 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <button
              onClick={startCreate}
              className="flex items-center gap-1 text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              テンプレートを追加
            </button>
          </>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                テンプレート名 <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
                placeholder="例: 監査用テンプレート"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">本文</label>
              <textarea
                maxLength={5000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="w-full text-sm border rounded-md px-3 py-2 bg-white text-gray-700 font-mono"
                rows={10}
              />
              <p className="text-right text-xs text-gray-400">{body.length} / 5000</p>
            </div>
            <div className="flex items-center gap-2 justify-end">
              <button
                onClick={() => setEditingId(null)}
                className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
              >
                戻る
              </button>
              <button
                onClick={handleSave}
                disabled={isSubmitting || !name.trim()}
                className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
              >
                {isSubmitting ? (
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    保存中...
                  </span>
                ) : (
                  '保存する'
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  )
}
