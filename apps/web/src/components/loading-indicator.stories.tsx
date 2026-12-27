import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LoadingIndicator } from './loading-indicator'

const meta = {
  title: 'Components/LoadingIndicator',
  component: LoadingIndicator,
  tags: ['autodocs'],
} satisfies Meta<typeof LoadingIndicator>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** ダイアログ内など、狭い領域では余白と文言を上書きする */
export const Compact: Story = {
  args: { label: 'GitHub チームを取得中...', className: 'py-8 text-sm' },
}
