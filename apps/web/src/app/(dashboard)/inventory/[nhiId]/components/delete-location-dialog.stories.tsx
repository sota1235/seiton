import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DeleteLocationDialog } from './delete-location-dialog'

const meta = {
  title: 'Dashboard/Inventory/Detail/DeleteLocationDialog',
  component: DeleteLocationDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    locationName: 'ghp_****abcd',
    isDeleting: false,
    onConfirm: () => {},
    onCancel: () => {},
  },
  decorators: [
    (Story) => (
      <div className="relative min-h-[300px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DeleteLocationDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Deleting: Story = {
  args: {
    isDeleting: true,
  },
}

/** 削除に失敗した場合はダイアログを閉じず理由を表示する */
export const WithError: Story = {
  args: {
    error: 'アーカイブに失敗しました: スキャナが検出した Location はアーカイブできません',
  },
}

export const Closed: Story = {
  args: {
    open: false,
  },
}
