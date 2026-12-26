import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { InventoryBackLink } from './inventory-back-link'

const meta = {
  title: 'Dashboard/Inventory/InventoryBackLink',
  component: InventoryBackLink,
  tags: ['autodocs'],
} satisfies Meta<typeof InventoryBackLink>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: { fallbackTab: 'credentials' },
}
