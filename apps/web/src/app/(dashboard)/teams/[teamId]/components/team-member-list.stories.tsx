import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { TeamMemberList } from './team-member-list'
import type { TeamMember } from './team-member-list'

const meta = {
  title: 'Dashboard/Teams/TeamMemberList',
  component: TeamMemberList,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-3xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TeamMemberList>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const sampleMembers: TeamMember[] = [
  {
    id: 'm-1',
    userId: 'user-1',
    name: '山田太郎',
    email: 'yamada@example.com',
    joinedAt: new Date(now.getTime() - 60 * 86400000).toISOString(),
  },
  {
    id: 'm-2',
    userId: 'user-2',
    name: '鈴木花子',
    email: 'suzuki@example.com',
    joinedAt: new Date(now.getTime() - 30 * 86400000).toISOString(),
  },
  {
    id: 'm-3',
    userId: 'user-3',
    name: '田中一郎',
    email: 'tanaka@example.com',
    joinedAt: new Date(now.getTime() - 7 * 86400000).toISOString(),
  },
]

export const Default: Story = {
  args: {
    members: sampleMembers,
    onRemove: () => {},
    isRemoving: false,
  },
}

/** メンバーを変更する権限がないユーザーには、削除の列を出さない */
export const ReadOnly: Story = {
  args: {
    members: sampleMembers,
  },
}

export const Empty: Story = {
  args: {
    members: [],
    onRemove: () => {},
    isRemoving: false,
  },
}

export const Removing: Story = {
  args: {
    members: sampleMembers,
    onRemove: () => {},
    isRemoving: true,
  },
}
