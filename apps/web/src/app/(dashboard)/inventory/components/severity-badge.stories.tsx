import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { SeverityBadge } from './severity-badge'

const meta = {
  title: 'Dashboard/Inventory/SeverityBadge',
  component: SeverityBadge,
  tags: ['autodocs'],
} satisfies Meta<typeof SeverityBadge>

export default meta
type Story = StoryObj<typeof meta>

export const Critical: Story = {
  args: { severity: 'critical' },
}

export const High: Story = {
  args: { severity: 'high' },
}

export const Medium: Story = {
  args: { severity: 'medium' },
}

export const Low: Story = {
  args: { severity: 'low' },
}

export const NoSeverity: Story = {
  args: { severity: null },
}
