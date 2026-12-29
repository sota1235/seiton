import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CreateTeamDialog } from './create-team-dialog'

const meta = {
  title: 'Dashboard/Teams/CreateTeamDialog',
  component: CreateTeamDialog,
  tags: ['autodocs'],
} satisfies Meta<typeof CreateTeamDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Open: Story = {
  args: {
    open: true,
    onClose: () => {},
    onSubmit: async () => true,
    isSubmitting: false,
  },
}

export const Submitting: Story = {
  args: {
    open: true,
    onClose: () => {},
    onSubmit: async () => true,
    isSubmitting: true,
  },
}

export const Closed: Story = {
  args: {
    open: false,
    onClose: () => {},
    onSubmit: async () => true,
    isSubmitting: false,
  },
}
