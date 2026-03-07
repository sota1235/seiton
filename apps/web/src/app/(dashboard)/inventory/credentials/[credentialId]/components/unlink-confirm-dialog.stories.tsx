import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { UnlinkConfirmDialog } from './unlink-confirm-dialog'

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/UnlinkConfirmDialog',
  component: UnlinkConfirmDialog,
  tags: ['autodocs'],
} satisfies Meta<typeof UnlinkConfirmDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    open: true,
    locationIdentifier: 'ghp_****abcd',
    isUnlinking: false,
    onConfirm: () => {},
    onCancel: () => {},
  },
}

export const Unlinking: Story = {
  args: {
    open: true,
    locationIdentifier: 'ghp_****abcd',
    isUnlinking: true,
    onConfirm: () => {},
    onCancel: () => {},
  },
}

export const LongIdentifier: Story = {
  args: {
    open: true,
    locationIdentifier:
      'arn:aws:iam::123456789012:role/very-long-role-name-for-production-deployment-service-account-with-extra-description',
    isUnlinking: false,
    onConfirm: () => {},
    onCancel: () => {},
  },
}
