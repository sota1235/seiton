import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { EnrichmentForm } from './enrichment-form'

const meta = {
  title: 'Dashboard/Inventory/Detail/EnrichmentForm',
  component: EnrichmentForm,
  tags: ['autodocs'],
  args: {
    onSubmit: fn(),
    onCancel: fn(),
    isSubmitting: false,
  },
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof EnrichmentForm>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Submitting: Story = {
  args: {
    isSubmitting: true,
  },
}
