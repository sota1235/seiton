import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { InventoryTabs } from './inventory-tabs'

const meta = {
  title: 'Dashboard/Inventory/InventoryTabs',
  component: InventoryTabs,
  tags: ['autodocs'],
  args: {
    onTabChange: fn(),
  },
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof InventoryTabs>

export default meta
type Story = StoryObj<typeof meta>

export const LocationActive: Story = {
  args: {
    activeTab: 'locations',
    locationCount: 24,
    substanceCount: 8,
  },
}

export const SubstanceActive: Story = {
  args: {
    activeTab: 'substances',
    locationCount: 24,
    substanceCount: 8,
  },
}

export const NoCounts: Story = {
  args: {
    activeTab: 'locations',
  },
}
