import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Lock } from 'lucide-react'
import { Badge } from './badge'

const meta = {
  title: 'UI/Badge',
  component: Badge,
  tags: ['autodocs'],
  args: { children: 'アーカイブ済み' },
} satisfies Meta<typeof Badge>

export default meta
type Story = StoryObj<typeof meta>

export const Neutral: Story = {}

export const Info: Story = { args: { tone: 'info', children: '実行中' } }

export const Success: Story = { args: { tone: 'success', children: '成功' } }

export const Warning: Story = { args: { tone: 'warning', children: '認証情報未設定' } }

export const Danger: Story = { args: { tone: 'danger', children: 'スキャン失敗' } }

export const WithIcon: Story = { args: { icon: <Lock />, children: 'seiton 管理' } }
