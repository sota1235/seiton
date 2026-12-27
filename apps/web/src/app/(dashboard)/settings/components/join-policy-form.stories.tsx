import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { JoinPolicyForm } from './join-policy-form'

const meta = {
  title: 'Dashboard/Settings/JoinPolicyForm',
  component: JoinPolicyForm,
  tags: ['autodocs'],
  args: { initialDomains: ['example.co.jp', 'example.com'] },
} satisfies Meta<typeof JoinPolicyForm>

export default meta
type Story = StoryObj<typeof meta>

export const AllowedDomains: Story = {}
export const InviteOnly: Story = { args: { initialDomains: [] } }
