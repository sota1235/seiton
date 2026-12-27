import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DismissLeakDialog, LeakDismissalControl } from './leak-dismissal-control'

const meta = {
  title: 'Dashboard/Inbox/LeakDismissalControl',
  component: LeakDismissalControl,
  tags: ['autodocs'],
  args: { leakId: 'leak-1', isDismissed: false, onChanged: async () => {} },
} satisfies Meta<typeof LeakDismissalControl>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Dismissed: Story = { args: { isDismissed: true } }

export const Dialog: Story = {
  render: () => <DismissLeakDialog open onClose={() => {}} onSubmit={async () => ({ ok: true })} />,
}
