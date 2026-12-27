import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AllowedDomainsForm } from './allowed-domains-form'

const meta = {
  title: 'Dashboard/Settings/AllowedDomainsForm',
  component: AllowedDomainsForm,
  tags: ['autodocs'],
  args: { initialDomains: ['example.co.jp', 'example.com'] },
} satisfies Meta<typeof AllowedDomainsForm>

export default meta
type Story = StoryObj<typeof meta>

export const Configured: Story = {}
export const NotConfigured: Story = { args: { initialDomains: [] } }
