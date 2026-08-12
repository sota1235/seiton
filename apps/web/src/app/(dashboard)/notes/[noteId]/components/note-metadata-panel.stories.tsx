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
      ownerTeam: { id: 'team-1', name: 'payment' },
    },
    teams,
    onSave: async () => true,
    isSaving: false,
  },
}

export const AllUnset: Story = {
  args: {
    metadata: {
      category: 'other',
      ownerTeam: null,
    },
    teams,
    onSave: async () => true,
    isSaving: false,
  },
}
