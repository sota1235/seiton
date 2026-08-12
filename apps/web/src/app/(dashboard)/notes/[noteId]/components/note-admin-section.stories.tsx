import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteAdminSection } from './note-admin-section'

const meta = {
  title: 'Dashboard/Notes/NoteDetail/NoteAdminSection',
  component: NoteAdminSection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteAdminSection>

export default meta
type Story = StoryObj<typeof meta>

const candidates = [
  { id: 'user-1', name: 'Taro', email: 'taro@example.com' },
  { id: 'user-2', name: 'Hanako', email: 'hanako@example.com' },
  { id: 'user-3', name: 'Jiro', email: 'jiro@example.com' },
]

export const Default: Story = {
  args: {
    admins: [
      { userId: 'user-1', name: 'Taro', email: 'taro@example.com' },
      { userId: 'user-2', name: 'Hanako', email: 'hanako@example.com' },
    ],
    candidates,
    onAdd: async () => true,
    onRemove: () => {},
    isSubmitting: false,
  },
}

export const LastAdmin: Story = {
  args: {
    admins: [
      { userId: 'user-1', name: 'Taro', email: 'taro@example.com' },
    ],
    candidates,
    onAdd: async () => true,
    onRemove: () => {},
    isSubmitting: false,
  },
}
