import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { EmptyState } from './empty-state'

const meta = {
  title: 'Components/EmptyState',
  component: EmptyState,
  tags: ['autodocs'],
  args: {
    message: 'チームが見つかりませんでした。',
  },
} satisfies Meta<typeof EmptyState>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithHint: Story = {
  args: {
    message: 'Credential が登録されていません。',
    children: <p className="text-sm mt-1">「Credential を追加」から登録できます。</p>,
  },
}
