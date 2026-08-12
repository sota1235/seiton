import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteList } from './note-list'
import type { NoteListItem } from './note-card'

const meta = {
  title: 'Dashboard/Notes/NoteList',
  component: NoteList,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteList>

export default meta
type Story = StoryObj<typeof meta>

const sampleNotes: NoteListItem[] = [
  {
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
    admins: [{ id: 'user-1', name: 'Taro' }],
    updatedAt: '2026-08-10T10:00:00Z',
  },
  {
    id: 'note-2',
    title: '退職者 X 引き継ぎ',
    description: null,
    category: 'audit',
    status: 'active',
    sensitivityLevel: 'high',
    ownerTeam: null,
    rotationPeriodDays: null,
    credentialCount: 12,
    locationCount: 20,
    admins: [{ id: 'user-2', name: 'Hanako' }],
    updatedAt: '2026-08-09T15:30:00Z',
  },
  {
    id: 'note-3',
    title: 'PCI DSS 監査対象',
    description: '四半期ローテーション対象のキー一式',
    category: 'audit',
    status: 'active',
    sensitivityLevel: 'critical',
    ownerTeam: { id: 'team-2', name: 'security' },
    rotationPeriodDays: 30,
    credentialCount: 5,
    locationCount: 11,
    admins: [
      { id: 'user-1', name: 'Taro' },
      { id: 'user-2', name: 'Hanako' },
    ],
    updatedAt: '2026-08-01T09:00:00Z',
  },
]

export const Default: Story = {
  args: {
    notes: sampleNotes,
  },
}

export const Empty: Story = {
  args: {
    notes: [],
  },
}
