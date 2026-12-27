import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { InvitationTable, type InvitationTableProps } from './invitation-table'

const onCancel: InvitationTableProps['onCancel'] = async () => ({ ok: true })

const meta = {
  title: 'Dashboard/Users/InvitationTable',
  component: InvitationTable,
  tags: ['autodocs'],
  args: {
    items: [
      { id: 'inv-1', email: 'suzuki@partner.example', role: 'member', createdAt: '2026-12-20T00:00:00Z' },
      { id: 'inv-2', email: 'takahashi@example.com', role: 'admin', createdAt: '2026-12-24T00:00:00Z' },
    ],
    onCancel,
  },
} satisfies Meta<typeof InvitationTable>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const CancelFailed: Story = {
  args: { onCancel: async () => ({ ok: false, error: '招待が見つかりません。すでに参加したか、取り消されています' }) },
}
