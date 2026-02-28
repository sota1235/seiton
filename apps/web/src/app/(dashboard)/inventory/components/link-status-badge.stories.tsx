import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LinkStatusBadge } from './link-status-badge'

const meta = {
  title: 'Dashboard/Inventory/LinkStatusBadge',
  component: LinkStatusBadge,
  tags: ['autodocs'],
} satisfies Meta<typeof LinkStatusBadge>

export default meta
type Story = StoryObj<typeof meta>

export const Linked: Story = {
  args: { isLinked: true },
}

export const Unlinked: Story = {
  args: { isLinked: false },
}
