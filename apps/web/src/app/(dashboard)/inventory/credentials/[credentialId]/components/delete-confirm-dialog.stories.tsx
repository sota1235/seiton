import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DeleteConfirmDialog } from './delete-confirm-dialog'

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/DeleteConfirmDialog',
  component: DeleteConfirmDialog,
  tags: ['autodocs'],
} satisfies Meta<typeof DeleteConfirmDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    open: true,
    serviceName: 'Deploy Bot',
    isDeleting: false,
    onConfirm: () => {},
    onCancel: () => {},
  },
}

export const Deleting: Story = {
  args: {
    open: true,
    serviceName: 'Deploy Bot',
    isDeleting: true,
    onConfirm: () => {},
    onCancel: () => {},
  },
}
