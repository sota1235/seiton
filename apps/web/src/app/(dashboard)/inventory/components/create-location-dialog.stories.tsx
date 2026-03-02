import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CreateLocationDialog } from './create-location-dialog'

const meta = {
  title: 'Dashboard/Inventory/CreateLocationDialog',
  component: CreateLocationDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    onClose: () => {},
    onSubmit: async () => {},
    isSubmitting: false,
  },
  decorators: [
    (Story) => (
      <div className="relative min-h-[500px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CreateLocationDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Submitting: Story = {
  args: {
    isSubmitting: true,
  },
}

export const Closed: Story = {
  args: {
    open: false,
  },
}
