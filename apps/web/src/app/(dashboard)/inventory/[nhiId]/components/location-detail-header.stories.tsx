import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LocationDetailHeader } from './location-detail-header'

const meta = {
  title: 'Dashboard/Inventory/Detail/LocationDetailHeader',
  component: LocationDetailHeader,
  tags: ['autodocs'],
  args: {
    title: 'ghp_****abcd',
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

/** スキャナ由来の Location はアーカイブできないためボタンが無効化される。名前を付けられるよう、編集はできる */
export const ScannerManaged: Story = {
  args: {
    isManual: false,
  },
}
