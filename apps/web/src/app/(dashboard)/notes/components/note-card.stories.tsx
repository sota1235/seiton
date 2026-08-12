import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteCard } from './note-card'
import type { NoteListItem } from './note-card'

const meta = {
  title: 'Dashboard/Notes/NoteCard',
  component: NoteCard,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteCard>

export default meta
type Story = StoryObj<typeof meta>

const baseNote: NoteListItem = {
  id: 'note-1',
  title: '決済基盤',
  description: 'Stripe を用いた本番決済フロー一式',
  category: 'system',
  status: 'active',
  sensitivityLevel: 'critical',
  ownerTeam: { id: 'team-1', name: 'payment' },
  rotationPeriodDays: 90,
  credentialCount: 3,
  locationCount: 8,
  admins: [
    { id: 'user-1', name: 'Taro' },
    { id: 'user-2', name: 'Hanako' },
  ],
  updatedAt: '2026-08-10T10:00:00Z',
}

export const Default: Story = {
  args: {
    note: baseNote,
  },
}

export const Archived: Story = {
  args: {
    note: {
      ...baseNote,
      id: 'note-2',
      title: '退職者 X 引き継ぎ',
      description: null,
      category: 'audit',
      status: 'archived',
      sensitivityLevel: 'high',
      ownerTeam: null,
      credentialCount: 12,
      locationCount: 20,
    },
  },
}

export const Minimal: Story = {
  args: {
    note: {
      ...baseNote,
      id: 'note-3',
      title: '社内バッチ基盤',
      description: null,
      category: 'other',
      sensitivityLevel: null,
      ownerTeam: null,
      rotationPeriodDays: null,
      credentialCount: 0,
      locationCount: 0,
      admins: [{ id: 'user-1', name: 'Taro' }],
    },
  },
}

export const ManyAdmins: Story = {
  args: {
    note: {
      ...baseNote,
      admins: [
        { id: 'user-1', name: 'Taro' },
        { id: 'user-2', name: 'Hanako' },
        { id: 'user-3', name: 'Jiro' },
        { id: 'user-4', name: 'Saburo' },
        { id: 'user-5', name: 'Shiro' },
      ],
    },
  },
}
