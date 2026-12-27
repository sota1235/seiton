import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { TeamEditForm } from './team-edit-form'

const meta = {
  title: 'Dashboard/Teams/TeamDetail/TeamEditForm',
  component: TeamEditForm,
  tags: ['autodocs'],
  args: {
    team: { name: 'Platform', description: '基盤の開発と運用' },
    onSubmit: () => {},
    onCancel: () => {},
    isSubmitting: false,
  },
} satisfies Meta<typeof TeamEditForm>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Submitting: Story = { args: { isSubmitting: true } }
