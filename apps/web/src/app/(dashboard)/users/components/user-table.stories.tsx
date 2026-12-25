import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { UserTable } from './user-table'
import type { UserItem } from './user-table'

const meta = {
  title: 'Dashboard/Users/UserTable',
  component: UserTable,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof UserTable>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const sampleItems: UserItem[] = [
  {
    id: 'user-1',
    name: '田中 太郎',
    email: 'tanaka@example.com',
    role: 'admin',
    createdAt: new Date(now.getTime() - 120 * 86400000).toISOString(),
    teams: [
      { id: 'team-1', name: 'Platform' },
      { id: 'team-2', name: 'SRE' },
    ],
  },
  {
    id: 'user-2',
    name: '鈴木 花子',
    email: 'suzuki@example.com',
    role: 'member',
    createdAt: new Date(now.getTime() - 90 * 86400000).toISOString(),
    teams: [{ id: 'team-1', name: 'Platform' }],
  },
  {
    id: 'user-3',
    name: '佐藤 次郎',
    email: 'sato@example.com',
    role: 'member',
    createdAt: new Date(now.getTime() - 60 * 86400000).toISOString(),
    teams: [],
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

export const WithRoleManagement: Story = {
  args: {
    items: sampleItems,
    currentUserId: 'user-1',
    canManageRoles: true,
    onUsersChange: () => console.log('users changed'),
  },
}

const deactivatedItem: UserItem = {
  id: 'user-4',
  name: '高橋 四郎',
  email: 'takahashi@example.com',
  role: 'admin',
  deactivatedAt: new Date(now.getTime() - 7 * 86400000).toISOString(),
  createdAt: new Date(now.getTime() - 200 * 86400000).toISOString(),
  teams: [{ id: 'team-2', name: 'SRE' }],
}

/** 管理者として表示した状態。"…" メニューからロールの変更・無効化・有効化ができる */
export const WithUserManagement: Story = {
  args: {
    // 無効化されたユーザーは、API の並び順に関わらず一覧の後ろにまとめて表示される
    items: [deactivatedItem, ...sampleItems],
    currentUserId: 'user-1',
    canManageRoles: true,
    canDeactivate: true,
    onUsersChange: () => console.log('users changed'),
  },
}

/** メンバーとして表示した状態。無効化されたユーザーは見えるが、操作はできない */
export const WithDeactivatedUserReadOnly: Story = {
  args: {
    items: [...sampleItems, deactivatedItem],
    currentUserId: 'user-2',
  },
}

export const ManyTeams: Story = {
  args: {
    items: [
      {
        id: 'user-many',
        name: '山田 三郎',
        email: 'yamada@example.com',
        role: 'admin',
        createdAt: new Date(now.getTime() - 30 * 86400000).toISOString(),
        teams: [
          { id: 'team-1', name: 'Platform' },
          { id: 'team-2', name: 'SRE' },
          { id: 'team-3', name: 'Backend' },
          { id: 'team-4', name: 'Frontend' },
          { id: 'team-5', name: 'Security' },
          { id: 'team-6', name: 'Data Engineering' },
        ],
      },
    ],
  },
}
