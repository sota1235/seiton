import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { UserCombobox, type UserComboboxProps } from './user-combobox'

const sampleUsers = [
  { id: 'user-1', name: '田中太郎', email: 'tanaka@example.com' },
  { id: 'user-2', name: '鈴木花子', email: 'suzuki@example.com' },
  { id: 'user-3', name: '佐藤次郎', email: 'sato@example.com' },
]

const meta = {
  title: 'Dashboard/Inventory/UserCombobox',
  component: UserCombobox,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof UserCombobox>

export default meta

export const SingleSelect: StoryObj<UserComboboxProps> = {
  args: {
    users: sampleUsers,
    currentUserId: 'user-2',
    selectedUserId: '',
    onSelect: fn(),
  },
}

export const SingleSelectWithSelection: StoryObj<UserComboboxProps> = {
  args: {
    users: sampleUsers,
    currentUserId: 'user-2',
    selectedUserId: 'user-1',
    onSelect: fn(),
  },
}

export const MultiSelect: StoryObj<UserComboboxProps> = {
  args: {
    multiple: true,
    users: sampleUsers,
    currentUserId: 'user-2',
    selectedUserIds: [],
    onChange: fn(),
  },
}

export const MultiSelectWithSelections: StoryObj<UserComboboxProps> = {
  args: {
    multiple: true,
    users: sampleUsers,
    currentUserId: 'user-2',
    selectedUserIds: ['user-1', 'user-3'],
    onChange: fn(),
  },
}

export const WithExcludedUsers: StoryObj<UserComboboxProps> = {
  args: {
    users: sampleUsers,
    currentUserId: 'user-2',
    excludeUserIds: ['user-1'],
    selectedUserId: '',
    onSelect: fn(),
  },
}

export const NoUsers: StoryObj<UserComboboxProps> = {
  args: {
    users: [],
    selectedUserId: '',
    onSelect: fn(),
  },
}
