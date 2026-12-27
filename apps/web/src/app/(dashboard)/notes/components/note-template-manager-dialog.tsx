'use client'

import { useState, useCallback } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Dialog } from '@/components/dialog'
import { FormFooter } from '@/components/form-footer'
import { Button, IconButton } from '@/components/ui/button'
import { Field, Input, Textarea } from '@/components/ui/field'
import type { NoteTemplateOption } from './create-note-dialog'

export type NoteTemplateManagerDialogProps = {
  open: boolean
  templates: NoteTemplateOption[]
  onClose: () => void
  /** 成功時 true を返す。失敗時は編集フォームの入力を保持する */
  onCreate: (data: { name: string; body: string }) => Promise<boolean>
  onUpdate: (templateId: string, data: { name: string; body: string }) => Promise<boolean>
  onDelete: (templateId: string) => Promise<void>
  isSubmitting: boolean
}

export function NoteTemplateManagerDialog({
  open, templates, onClose, onCreate, onUpdate, onDelete, isSubmitting,
}: NoteTemplateManagerDialogProps) {
  // 'new' = 新規作成フォーム、それ以外 = 編集中のテンプレート ID
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [body, setBody] = useState('')

  const handleClose = useCallback(() => {
    setEditingId(null)
    setName('')
    setBody('')
    onClose()
  }, [onClose])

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
    const ok = editingId === 'new'
      ? await onCreate({ name, body })
      : editingId
        ? await onUpdate(editingId, { name, body })
        : false
    // 失敗時（同名 409 等）は編集フォームと入力を保持する
    if (!ok) return
    setEditingId(null)
    setName('')
    setBody('')
  }

  async function handleDelete(template: NoteTemplateOption) {
    if (!confirm(`テンプレート「${template.name}」を削除しますか?`)) return
    await onDelete(template.id)
  }

  return (
    <Dialog open={open} onClose={handleClose} title="メモテンプレートの管理" className="max-w-lg">

      <div className="p-5 space-y-3">
        {editingId === null ? (
          <>
            {templates.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">テンプレートはまだありません。</p>
            ) : (
              <ul className="divide-y">
                {templates.map((template) => (
                  <li key={template.id} className="flex items-center gap-2 py-2 first:pt-0">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium [overflow-wrap:anywhere]">{template.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {template.body.split('\n')[0] || '（空）'}
                      </p>
                    </div>
                    <IconButton label={`${template.name} を編集`} icon={<Pencil />} onClick={() => startEdit(template)} />
                    <IconButton
                      label={`${template.name} を削除`}
                      icon={<Trash2 />}
                      onClick={() => handleDelete(template)}
                      disabled={isSubmitting}
                    />
                  </li>
                ))}
              </ul>
            )}
            <Button icon={<Plus />} onClick={startCreate}>
              テンプレートを追加
            </Button>
          </>
        ) : (
          <div className="space-y-4">
            <Field htmlFor="template-name" label="テンプレート名" required>
              <Input
                id="template-name"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例: 監査用テンプレート"
              />
            </Field>
            <Field htmlFor="template-body" label="本文" hint={`Markdown で書けます（${body.length} / 5000 文字）`}>
              <Textarea
                id="template-body"
                aria-describedby="template-body-hint"
                maxLength={5000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="font-mono"
                rows={10}
              />
            </Field>
            <FormFooter
              onCancel={() => setEditingId(null)}
              onSubmit={handleSave}
              submitLabel="保存する"
              busyLabel="保存中..."
              isSubmitting={isSubmitting}
              disabled={!name.trim()}
            />
          </div>
        )}
      </div>
    </Dialog>
  )
}
