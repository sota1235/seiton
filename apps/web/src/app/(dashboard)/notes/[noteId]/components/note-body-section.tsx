'use client'

import { useState } from 'react'
import { FormFooter } from '@/components/form-footer'
import { MarkdownContent } from '@/components/markdown-content'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/field'
import { Section } from '@/components/ui/section'
import { Tabs } from '@/components/ui/tabs'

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
    <Section
      title="メモ"
      data-testid="note-body-section"
      actions={
        !isEditing && (
          <Button size="sm" onClick={startEdit}>
            メモを編集
          </Button>
        )
      }
    >
      {isEditing ? (
        <div className="space-y-3">
          <Tabs
            label="メモの表示"
            value={isPreviewing ? 'preview' : 'write'}
            onChange={(next) => setIsPreviewing(next === 'preview')}
            tabs={[
              { value: 'write', label: '入力' },
              { value: 'preview', label: 'プレビュー' },
            ]}
          />

          {isPreviewing ? (
            <div className="min-h-[13rem]">
              {draft.trim() ? (
                <MarkdownContent source={draft} />
              ) : (
                <p className="text-sm text-muted-foreground">プレビューする内容がありません。</p>
              )}
            </div>
          ) : (
            <Textarea
              aria-label="メモ"
              aria-describedby="note-body-hint"
              maxLength={5000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="font-mono"
              rows={10}
              placeholder={'## 概要\nこのノートが束ねるキーの説明や Revoke 手順などを記録できます。'}
            />
          )}

          <p id="note-body-hint" className="text-xs text-muted-foreground">
            Markdown で書けます（{draft.length} / 5000 文字）
          </p>
          <FormFooter
            onCancel={() => setIsEditing(false)}
            onSubmit={handleSave}
            submitLabel="保存する"
            busyLabel="保存中..."
            isSubmitting={isSaving}
          />
        </div>
      ) : body ? (
        <MarkdownContent source={body} />
      ) : (
        <p className="text-sm text-muted-foreground">
          メモはまだありません。運用手順や背景を書き残せます。
        </p>
      )}
    </Section>
  )
}
