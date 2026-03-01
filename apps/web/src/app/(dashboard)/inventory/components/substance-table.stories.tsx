import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { SubstanceTable } from './substance-table'
import type { SubstanceItem } from './substance-table'

const meta = {
  title: 'Dashboard/Inventory/SubstanceTable',
  component: SubstanceTable,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-5xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SubstanceTable>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const sampleItems: SubstanceItem[] = [
  {
    id: 'sub-1',
    serviceName: 'Deploy Bot',
    keyType: 'pat',
    purpose: 'CI/CD デプロイ用',
    ownerTeamName: 'Platform',
    ownerTeamId: 'team-1',
    sensitivityLevel: 'high',
    lastRotatedAt: new Date(now.getTime() - 45 * 86400000).toISOString(),
    rotationPeriodDays: 90,
    status: 'active',
    locationCount: 3,
    highestRiskSeverity: 'high',
    riskCount: 2,
    createdAt: new Date(now.getTime() - 120 * 86400000).toISOString(),
  },
  {
    id: 'sub-2',
    serviceName: 'Monitoring Service',
    keyType: 'service_account',
    purpose: 'メトリクス収集',
    ownerTeamName: 'SRE',
    ownerTeamId: 'team-2',
    sensitivityLevel: 'medium',
    lastRotatedAt: null,
    rotationPeriodDays: null,
    status: 'active',
    locationCount: 1,
    highestRiskSeverity: null,
    riskCount: 0,
    createdAt: new Date(now.getTime() - 60 * 86400000).toISOString(),
  },
  {
    id: 'sub-3',
    serviceName: 'Legacy API Key',
    keyType: 'api_key',
    purpose: null,
    ownerTeamName: null,
    ownerTeamId: null,
    sensitivityLevel: 'critical',
    lastRotatedAt: new Date(now.getTime() - 200 * 86400000).toISOString(),
    rotationPeriodDays: 90,
    status: 'active',
    locationCount: 5,
    highestRiskSeverity: 'critical',
    riskCount: 3,
    createdAt: new Date(now.getTime() - 365 * 86400000).toISOString(),
  },
]

export const Default: Story = {
  args: {
    items: sampleItems,
  },
}

export const Empty: Story = {
  args: {
    items: [],
  },
}

export const SingleItem: Story = {
  args: {
    items: sampleItems.slice(0, 1),
  },
}
