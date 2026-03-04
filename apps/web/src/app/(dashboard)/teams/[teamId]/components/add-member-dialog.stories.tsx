import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AddMemberDialog } from './add-member-dialog'

const meta = {
  title: 'Dashboard/Teams/AddMemberDialog',
  component: AddMemberDialog,
  tags: ['autodocs'],
} satisfies Meta<typeof AddMemberDialog>

export default meta
type Story = StoryObj<typeof meta>

const sampleUsers = [
  { id: 'user-1', name: '山田太郎', email: 'yamada@example.com' },
  { id: 'user-2', name: '鈴木花子', email: 'suzuki@example.com' },
  { id: 'user-3', name: '田中一郎', email: 'tanaka@example.com' },
  { id: 'user-4', name: '佐藤次郎', email: 'sato@example.com' },
]

export const Open: Story = {
  args: {
    open: true,
    onClose: () => {},
    onSubmit: async () => {},
    isSubmitting: false,
    existingMemberIds: ['user-1'],
    users: sampleUsers,
  },
}

export const AllMembersAdded: Story = {
  args: {
    open: true,
    onClose: () => {},
    onSubmit: async () => {},
    isSubmitting: false,
    existingMemberIds: ['user-1', 'user-2', 'user-3', 'user-4'],
    users: sampleUsers,
  },
}

export const Submitting: Story = {
  args: {
    open: true,
    onClose: () => {},
    onSubmit: async () => {},
    isSubmitting: true,
    existingMemberIds: [],
    users: sampleUsers,
  },
}
