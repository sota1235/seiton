import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteInfoSection } from './note-info-section'

const meta = {
  title: 'Dashboard/Notes/NoteDetail/NoteInfoSection',
  component: NoteInfoSection,
  tags: ['autodocs'],
  args: {
    note: {
      title: '決済基盤',
      description: 'Stripe を用いた本番決済フロー一式',
      category: 'system',
      ownerTeam: { id: 'team-1', name: 'payment' },
    },
  },
} satisfies Meta<typeof NoteInfoSection>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Minimal: Story = {
  args: { note: { title: '社内バッチ基盤', description: null, category: 'other', ownerTeam: null } },
}
