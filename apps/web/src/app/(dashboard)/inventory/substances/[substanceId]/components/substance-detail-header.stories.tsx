import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { SubstanceDetailHeader } from './substance-detail-header'

const meta = {
  title: 'Dashboard/Inventory/SubstanceDetail/SubstanceDetailHeader',
  component: SubstanceDetailHeader,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SubstanceDetailHeader>

export default meta
type Story = StoryObj<typeof meta>

export const Active: Story = {
  args: {
    serviceName: 'Deploy Bot',
    keyType: 'pat',
    status: 'active',
    highestRiskSeverity: 'high',
    onEdit: () => {},
    onDelete: () => {},
  },
}

export const Revoked: Story = {
  args: {
    serviceName: 'Legacy CI Token',
    keyType: 'api_key',
    status: 'revoked',
    highestRiskSeverity: null,
    onEdit: () => {},
    onDelete: () => {},
  },
}

export const NoRisk: Story = {
  args: {
    serviceName: 'Monitoring Service',
    keyType: 'service_account',
    status: 'active',
    highestRiskSeverity: null,
    onEdit: () => {},
    onDelete: () => {},
  },
}
