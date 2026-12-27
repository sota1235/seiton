import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { InviteUserDialog, type InviteUserDialogProps } from './invite-user-dialog'

const onInvite: InviteUserDialogProps['onInvite'] = async () => ({ ok: true })

const meta = {
  title: 'Dashboard/Users/InviteUserDialog',
  component: InviteUserDialog,
  tags: ['autodocs'],
  args: { open: true, onClose: () => {}, onInvite },
} satisfies Meta<typeof InviteUserDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const Failed: Story = {
  args: { onInvite: async () => ({ ok: false, error: 'このメールアドレスの人は、すでに組織にいます' }) },
}
