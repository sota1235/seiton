import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AttachNoteDialog } from './attach-note-dialog'

const meta = {
  title: 'Dashboard/Inventory/AttachNoteDialog',
  component: AttachNoteDialog,
  tags: ['autodocs'],
} satisfies Meta<typeof AttachNoteDialog>

export default meta
type Story = StoryObj<typeof meta>

const candidates = [
  { id: 'note-1', title: '決済基盤', description: 'Stripe を用いた本番決済フロー一式', alreadyAttached: false },
  { id: 'note-2', title: 'PCI DSS 監査対象', description: null, alreadyAttached: true },
  { id: 'note-3', title: '退職者引き継ぎ 2026-08', description: '棚卸し対象の Credential 一式', alreadyAttached: false },
]

export const Default: Story = {
  args: {
    open: true,
    candidates,
    loading: false,
    onClose: () => {},
    onSubmit: async () => true,
    isSubmitting: false,
  },
}

export const Loading: Story = {
  args: {
    ...Default.args,
    candidates: [],
    loading: true,
  },
}

export const Empty: Story = {
  args: {
    ...Default.args,
    candidates: [],
  },
}

export const Submitting: Story = {
  args: {
    ...Default.args,
    isSubmitting: true,
  },
}
