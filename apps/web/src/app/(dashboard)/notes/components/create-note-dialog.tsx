'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { FormFooter } from '@/components/form-footer'
import { Field, Input, Select, Textarea } from '@/components/ui/field'
import { NOTE_CATEGORY_OPTIONS } from '@/lib/constants'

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
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('other')
  const [templateId, setTemplateId] = useState('')
  const [body, setBody] = useState('')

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
    <Dialog open={open} onClose={onClose} title="ノートを作成" className="max-w-lg">

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <Field htmlFor="note-title" label="タイトル" required>
          <Input
            id="note-title"
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例: 決済基盤"
          />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field htmlFor="note-description" label="説明">
            <Input
              id="note-description"
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="一行要約（任意）"
            />
          </Field>
          <Field htmlFor="note-category" label="カテゴリ">
            <Select id="note-category" value={category} onChange={(e) => setCategory(e.target.value)}>
              {NOTE_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </Select>
          </Field>
        </div>

        {templates.length > 0 && (
          <Field htmlFor="note-template" label="メモのテンプレート">
            <Select id="note-template" value={templateId} onChange={(e) => handleTemplateChange(e.target.value)}>
              <option value="">使わない</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
          </Field>
        )}

        <Field htmlFor="note-body" label="メモ" hint={`Markdown で書けます（${body.length} / 5000 文字）`}>
          <Textarea
            id="note-body"
            aria-describedby="note-body-hint"
            maxLength={5000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="font-mono"
            rows={8}
            placeholder={'## 概要\nこのノートが束ねるキーの説明や Revoke 手順などを記録できます。'}
          />
        </Field>

        <p className="text-xs text-muted-foreground">{footnote}</p>

        <FormFooter
          onCancel={onClose}
          submitLabel="作成する"
          busyLabel="作成中..."
          isSubmitting={isSubmitting}
          disabled={!title.trim()}
          className="pt-2"
        />
      </form>
    </Dialog>
  )
}
