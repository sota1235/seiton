import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteEditForm } from './note-edit-form'

const meta = {
  title: 'Dashboard/Notes/NoteDetail/NoteEditForm',
  component: NoteEditForm,
  tags: ['autodocs'],
  args: {
    note: {
      title: '決済基盤',
      description: 'Stripe を用いた本番決済フロー一式',
      category: 'system',
      ownerTeam: { id: 'team-1', name: 'payment' },
    },
    teams: [
      { id: 'team-1', name: 'payment' },
      { id: 'team-2', name: 'security' },
    ],
    onSubmit: () => {},
    onCancel: () => {},
    isSubmitting: false,
  },
} satisfies Meta<typeof NoteEditForm>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Submitting: Story = { args: { isSubmitting: true } }
