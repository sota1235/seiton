import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Plus, Trash2 } from 'lucide-react'
import { Button, IconButton } from './button'

const meta = {
  title: 'UI/Button',
  component: Button,
  tags: ['autodocs'],
  args: { children: 'チームを作成' },
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

/** 一番してほしい操作。1 か所に 1 つまで */
export const Primary: Story = { args: { variant: 'primary', icon: <Plus /> } }

export const Secondary: Story = { args: { children: '編集' } }

/** 取り消せない操作の入口 */
export const Danger: Story = { args: { variant: 'danger', icon: <Trash2 />, children: '削除' } }

/** 確認ダイアログで実行するボタン */
export const DangerSolid: Story = { args: { variant: 'dangerSolid', children: '削除する' } }

export const Ghost: Story = { args: { variant: 'ghost', children: 'すべて解除' } }

/** 一覧の行やセクションの見出しの中 */
export const Small: Story = { args: { size: 'sm', children: 'スキャン実行' } }

export const Busy: Story = { args: { variant: 'primary', busy: true, busyLabel: '作成中...' } }

export const Disabled: Story = { args: { variant: 'primary', disabled: true } }

export const IconOnly: Story = {
  render: () => <IconButton label="削除" icon={<Trash2 />} />,
}
