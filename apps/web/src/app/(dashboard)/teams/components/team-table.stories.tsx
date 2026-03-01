import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { TeamTable } from './team-table'
import type { TeamItem } from './team-table'

const meta = {
  title: 'Dashboard/Teams/TeamTable',
  component: TeamTable,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TeamTable>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const sampleItems: TeamItem[] = [
  {
    id: 'team-1',
    name: 'Platform',
    description: 'プラットフォームチーム',
    memberCount: 5,
    createdAt: new Date(now.getTime() - 120 * 86400000).toISOString(),
  },
  {
    id: 'team-2',
    name: 'SRE',
    description: 'Site Reliability Engineering',
    memberCount: 3,
    createdAt: new Date(now.getTime() - 90 * 86400000).toISOString(),
  },
  {
    id: 'team-3',
    name: 'Backend',
    description: null,
    memberCount: 8,
    createdAt: new Date(now.getTime() - 60 * 86400000).toISOString(),
  },
]

export const Default: Story = {
  args: {
    items: sampleItems,
  },
}

export const Empty: Story = {
  args: {
    items: [],
  },
}

export const SingleItem: Story = {
  args: {
    items: sampleItems.slice(0, 1),
  },
}
