import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ManagedBadge } from './managed-badge'

const meta = {
  title: 'Components/ManagedBadge',
  component: ManagedBadge,
  tags: ['autodocs'],
} satisfies Meta<typeof ManagedBadge>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithIntegrationName: Story = {
  args: {
    integrationName: 'Google Cloud (production)',
  },
}
