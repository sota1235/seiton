import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DismissLeakDialog, LeakDismissalControl } from './leak-dismissal-control'

const meta = {
  title: 'Dashboard/Inbox/LeakDismissalControl',
  component: LeakDismissalControl,
  tags: ['autodocs'],
  args: { leak: { id: 'leak-1', dismissal: null, places: [] }, onChanged: async () => {} },
} satisfies Meta<typeof LeakDismissalControl>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Dismissed: Story = { args: {
    leak: {
      id: 'leak-1',
      places: [],
      dismissal: { reason: 'test', note: null, dismissedByName: '佐藤 花子', dismissedAt: '2026-12-26T00:00:00Z' },
    },
  },
 }

export const Dialog: Story = {
  render: () => <DismissLeakDialog open onClose={() => {}} onSubmit={async () => ({ ok: true })} />,
}
