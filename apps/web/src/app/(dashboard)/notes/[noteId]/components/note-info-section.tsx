'use client'

import { DescriptionItem, DescriptionList } from '@/components/ui/description-list'
import { Section } from '@/components/ui/section'
import { noteCategoryLabel } from '@/lib/constants'

export type NoteInfo = {
  title: string
  description: string | null
  category: string
  ownerTeam: { id: string; name: string } | null
}

export function NoteInfoSection({ note }: { note: NoteInfo }) {
  return (
    <Section title="ノート情報" data-testid="note-info-section">
      <DescriptionList>
        {note.description && (
          <DescriptionItem term="説明" wide>
            {note.description}
          </DescriptionItem>
        )}
        <DescriptionItem term="カテゴリ">{noteCategoryLabel(note.category)}</DescriptionItem>
        <DescriptionItem term="管理チーム">{note.ownerTeam?.name}</DescriptionItem>
      </DescriptionList>
    </Section>
  )
}
