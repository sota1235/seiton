import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { UndoReplacementDialog } from './undo-replacement-dialog'

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/UndoReplacementDialog',
  component: UndoReplacementDialog,
  tags: ['autodocs'],
  args: { open: true, isSubmitting: false, onConfirm: () => {}, onCancel: () => {} },
} satisfies Meta<typeof UndoReplacementDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const Submitting: Story = { args: { isSubmitting: true } }
