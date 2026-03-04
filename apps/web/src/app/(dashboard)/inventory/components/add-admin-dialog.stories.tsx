import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { AddAdminDialog } from './add-admin-dialog'

const sampleUsers = [
  { id: 'user-1', name: '田中太郎', email: 'tanaka@example.com' },
  { id: 'user-2', name: '鈴木花子', email: 'suzuki@example.com' },
  { id: 'user-3', name: '佐藤次郎', email: 'sato@example.com' },
]

const meta = {
  title: 'Dashboard/Inventory/AddAdminDialog',
  component: AddAdminDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    onClose: fn(),
    onSubmit: fn(),
    isSubmitting: false,
    existingAdminIds: [],
    users: sampleUsers,
    currentUserId: 'user-2',
  },
} satisfies Meta<typeof AddAdminDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithExistingAdmins: Story = {
  args: {
    existingAdminIds: ['user-1'],
  },
}

export const Submitting: Story = {
  args: {
    isSubmitting: true,
  },
}

export const NoUsers: Story = {
  args: {
    users: [],
    currentUserId: null,
  },
}

export const Closed: Story = {
  args: {
    open: false,
  },
}
