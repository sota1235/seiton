import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteBadgeList } from './related-notes-section'

const meta = {
  title: 'Dashboard/Inventory/NoteBadgeList',
  component: NoteBadgeList,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteBadgeList>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    notes: [
      { id: 'note-1', title: '決済基盤', sensitivityLevel: 'critical', status: 'active' },
      { id: 'note-2', title: 'PCI DSS 監査対象', sensitivityLevel: 'critical', status: 'active' },
    ],
  },
}

export const Empty: Story = {
  args: {
    notes: [],
  },
}
