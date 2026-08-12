import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteMetadataPanel } from './note-metadata-panel'

const meta = {
  title: 'Dashboard/Notes/NoteDetail/NoteMetadataPanel',
  component: NoteMetadataPanel,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteMetadataPanel>

export default meta
type Story = StoryObj<typeof meta>

const teams = [
  { id: 'team-1', name: 'payment' },
  { id: 'team-2', name: 'security' },
]

export const Default: Story = {
  args: {
    metadata: {
      category: 'system',
      sensitivityLevel: 'critical',
      ownerTeam: { id: 'team-1', name: 'payment' },
      rotationPeriodDays: 90,
      referenceUrl: 'https://example.com/runbook',
    },
    teams,
    onSave: async () => {},
    isSaving: false,
  },
}

export const AllUnset: Story = {
  args: {
    metadata: {
      category: 'other',
      sensitivityLevel: null,
      ownerTeam: null,
      rotationPeriodDays: null,
      referenceUrl: null,
    },
    teams,
    onSave: async () => {},
    isSaving: false,
  },
}
