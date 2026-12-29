import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AdminListSection } from './admin-list-section'

const meta = {
  title: 'Dashboard/Inventory/AdminListSection',
  component: AdminListSection,
  tags: ['autodocs'],
  args: {
    admins: [
      { userId: 'user_1', name: '山田 太郎', email: 'taro.yamada@example.com', managedByLabel: true },
      { userId: 'user_2', name: '佐藤 花子', email: 'hanako.sato@example.com' },
    ],
    onRemove: () => {},
    onAddClick: () => {},
    isRemoving: false,
  },
} satisfies Meta<typeof AdminListSection>

export default meta
type Story = StoryObj<typeof meta>

/** 接続先のラベルから設定された管理者は、画面からは外せない */
export const Default: Story = {}

export const Empty: Story = { args: { admins: [] } }
