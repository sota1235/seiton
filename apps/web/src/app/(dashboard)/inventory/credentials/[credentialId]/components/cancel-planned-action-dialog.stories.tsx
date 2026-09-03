import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { CancelPlannedActionDialog } from './cancel-planned-action-dialog'

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/CancelPlannedActionDialog',
  component: CancelPlannedActionDialog,
  tags: ['autodocs'],
  args: {
    onConfirm: fn(),
    onCancel: fn(),
  },
} satisfies Meta<typeof CancelPlannedActionDialog>

export default meta
type Story = StoryObj<typeof meta>

export const WithNote: Story = {
  args: {
    open: true,
    note: 'Workload Identity 移行が完了したら失効させる（担当: platform チーム）',
    isSubmitting: false,
  },
}

export const WithoutNote: Story = {
  args: {
    open: true,
    note: null,
    isSubmitting: false,
  },
}
