'use client'

import { useState } from 'react'
import { FormFooter } from '@/components/form-footer'
import { Field, Input, Textarea } from '@/components/ui/field'
import { Section } from '@/components/ui/section'

export type TeamEditFormProps = {
  /** 編集を始めたときの内容 */
  team: { name: string; description: string | null }
  onSubmit: (updates: { name: string; description: string | null }) => void
  onCancel: () => void
  isSubmitting: boolean
}

export function TeamEditForm({ team, onSubmit, onCancel, isSubmitting }: TeamEditFormProps) {
  const [name, setName] = useState(team.name)
  const [description, setDescription] = useState(team.description ?? '')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({ name, description: description || null })
  }

  return (
    <Section title="チームを編集">
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field htmlFor="edit-team-name" label="チーム名" required>
          <Input
            id="edit-team-name"
            required
            maxLength={50}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field htmlFor="edit-team-description" label="説明">
          <Textarea
            id="edit-team-description"
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
          />
        </Field>
        <FormFooter
          onCancel={onCancel}
          submitLabel="保存する"
          busyLabel="保存中..."
          isSubmitting={isSubmitting}
          disabled={!name.trim()}
        />
      </form>
    </Section>
  )
}
