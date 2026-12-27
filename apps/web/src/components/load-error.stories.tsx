import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LoadError } from './load-error'

const meta = {
  title: 'Components/LoadError',
  component: LoadError,
  tags: ['autodocs'],
  args: { onRetry: () => {} },
} satisfies Meta<typeof LoadError>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const CustomMessage: Story = {
  args: { message: 'チームを読み込めませんでした。' },
}
