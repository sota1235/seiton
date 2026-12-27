'use client'

import { useState } from 'react'
import { FormFooter } from '@/components/form-footer'
import { Field, Input, Select, Textarea } from '@/components/ui/field'
import { Section } from '@/components/ui/section'
import { NOTE_CATEGORY_OPTIONS } from '@/lib/constants'
import type { NoteInfo } from './note-info-section'

export type TeamOption = {
  id: string
  name: string
}

export type NoteUpdate = {
  title: string
  description: string | null
  category: string
  ownerTeamId: string | null
}

export type NoteEditFormProps = {
  /** 編集を始めたときの内容 */
  note: NoteInfo
  teams: TeamOption[]
  onSubmit: (updates: NoteUpdate) => void
  onCancel: () => void
  isSubmitting: boolean
}

export function NoteEditForm({ note, teams, onSubmit, onCancel, isSubmitting }: NoteEditFormProps) {
  const [title, setTitle] = useState(note.title)
  const [description, setDescription] = useState(note.description ?? '')
  const [category, setCategory] = useState(note.category)
  const [ownerTeamId, setOwnerTeamId] = useState(note.ownerTeam?.id ?? '')

  // チームの一覧を取得できていなくても、今の管理チームを選択肢に残す
  const { ownerTeam } = note
  const teamOptions = ownerTeam && !teams.some((team) => team.id === ownerTeam.id) ? [ownerTeam, ...teams] : teams

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({ title, description: description || null, category, ownerTeamId: ownerTeamId || null })
  }

  return (
    <Section title="ノートを編集" data-testid="note-info-section">
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field htmlFor="edit-note-title" label="タイトル" required>
          <Input
            id="edit-note-title"
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field htmlFor="edit-note-description" label="説明">
          <Textarea
            id="edit-note-description"
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
          />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field htmlFor="edit-note-category" label="カテゴリ">
            <Select id="edit-note-category" value={category} onChange={(e) => setCategory(e.target.value)}>
              {NOTE_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </Select>
          </Field>
          <Field htmlFor="edit-note-owner-team" label="管理チーム">
            <Select id="edit-note-owner-team" value={ownerTeamId} onChange={(e) => setOwnerTeamId(e.target.value)}>
              <option value="">未設定</option>
              {teamOptions.map((team) => (
                <option key={team.id} value={team.id}>{team.name}</option>
              ))}
            </Select>
          </Field>
        </div>
        <FormFooter
          onCancel={onCancel}
          submitLabel="保存する"
          busyLabel="保存中..."
          isSubmitting={isSubmitting}
          disabled={!title.trim()}
        />
      </form>
    </Section>
  )
}
