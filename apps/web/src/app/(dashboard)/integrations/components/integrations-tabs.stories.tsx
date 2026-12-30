import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { IntegrationsTabs } from './integrations-tabs'

const meta = {
  title: 'Dashboard/Integrations/IntegrationsTabs',
  component: IntegrationsTabs,
  tags: ['autodocs'],
  args: { current: 'scan' },
} satisfies Meta<typeof IntegrationsTabs>

export default meta
type Story = StoryObj<typeof meta>

export const Scan: Story = {}

export const Issues: Story = { args: { current: 'issues' } }

export const Extension: Story = { args: { current: 'extension' } }
