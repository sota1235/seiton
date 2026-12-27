import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ErrorBanner } from './error-banner'

const meta = {
  title: 'Components/ErrorBanner',
  component: ErrorBanner,
  tags: ['autodocs'],
  args: {
    message: '同じ識別子の Location が既に存在します',
  },
} satisfies Meta<typeof ErrorBanner>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
