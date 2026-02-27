import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ConnectGitHub } from './connect-github'

const meta = {
  title: 'Dashboard/Integrations/ConnectGitHub',
  component: ConnectGitHub,
  tags: ['autodocs'],
} satisfies Meta<typeof ConnectGitHub>

export default meta
type Story = StoryObj<typeof meta>

export const NotConfigured: Story = {
  args: {
    configured: false,
  },
}

export const Configured: Story = {
  args: {
    configured: true,
  },
}
