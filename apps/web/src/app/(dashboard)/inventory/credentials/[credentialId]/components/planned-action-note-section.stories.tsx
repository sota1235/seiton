import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { PlannedActionNoteSection } from './planned-action-note-section'

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/PlannedActionNoteSection',
  component: PlannedActionNoteSection,
  tags: ['autodocs'],
  args: {
    onEdit: fn(),
  },
} satisfies Meta<typeof PlannedActionNoteSection>

export default meta
type Story = StoryObj<typeof meta>

export const WithNote: Story = {
  args: {
    note: 'Workload Identity 移行が完了したら失効させる（担当: platform チーム）',
  },
}

export const WithoutNote: Story = {
  args: {
    note: null,
  },
}
