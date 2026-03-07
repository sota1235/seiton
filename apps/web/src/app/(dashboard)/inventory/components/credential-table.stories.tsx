import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CredentialTable } from './credential-table'
import type { CredentialItem } from './credential-table'

const meta = {
  title: 'Dashboard/Inventory/CredentialTable',
  component: CredentialTable,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-5xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CredentialTable>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const sampleItems: CredentialItem[] = [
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

export const WithUnlinkedItems: Story = {
  args: {
    items: [
      sampleItems[0]!,
      {
        ...sampleItems[1]!,
        locationCount: 0,
      },
      sampleItems[2]!,
    ],
  },
}
