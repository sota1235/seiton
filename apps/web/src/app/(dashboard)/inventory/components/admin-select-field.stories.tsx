import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { AdminSelectField } from './admin-select-field'

const sampleUsers = [
  { id: 'user-1', name: '田中太郎', email: 'tanaka@example.com' },
  { id: 'user-2', name: '鈴木花子', email: 'suzuki@example.com' },
  { id: 'user-3', name: '佐藤次郎', email: 'sato@example.com' },
]

const meta = {
  title: 'Dashboard/Inventory/AdminSelectField',
  component: AdminSelectField,
  tags: ['autodocs'],
  args: {
    users: sampleUsers,
    currentUserId: 'user-1',
    selectedUserIds: ['user-1'],
    onChange: fn(),
  },
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AdminSelectField>

export default meta
type Story = StoryObj<typeof meta>

/** 既定値としてログイン中のユーザー自身が選択されている状態 */
export const Default: Story = {}

export const MultipleAdmins: Story = {
  args: {
    selectedUserIds: ['user-1', 'user-3'],
  },
}

export const NoAdmins: Story = {
  args: {
    selectedUserIds: [],
  },
}

export const FetchError: Story = {
  args: {
    users: [],
    currentUserId: null,
    selectedUserIds: [],
    error: 'ユーザー一覧の取得に失敗しました',
  },
}
