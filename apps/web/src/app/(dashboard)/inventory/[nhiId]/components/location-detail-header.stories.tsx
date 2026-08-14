import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LocationDetailHeader } from './location-detail-header'

const meta = {
  title: 'Dashboard/Inventory/Detail/LocationDetailHeader',
  component: LocationDetailHeader,
  tags: ['autodocs'],
  args: {
    identifier: 'ghp_****abcd',
    isLinked: true,
    isManual: true,
    onEdit: () => {},
    onDelete: () => {},
  },
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof LocationDetailHeader>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Unlinked: Story = {
  args: {
    isLinked: false,
  },
}

/** スキャナ由来の Location は編集・削除できないためボタンが無効化される */
export const ScannerManaged: Story = {
  args: {
    isManual: false,
  },
}
