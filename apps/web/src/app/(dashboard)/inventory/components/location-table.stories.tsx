import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LocationTable } from './location-table'
import type { LocationItem } from './location-table'

const meta = {
  title: 'Dashboard/Inventory/LocationTable',
  component: LocationTable,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-5xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof LocationTable>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const sampleItems: LocationItem[] = [
  {
    id: 'loc-1',
    identifier: 'ghp_****abcd',
    integrationType: 'github',
    locationType: 'secret',
    path: 'my-org/api-server/.github/workflows/deploy.yml',
    integrationName: 'GitHub App',
    isLinked: true,
    substanceName: 'Deploy Bot',
    highestRiskSeverity: 'high',
    riskCount: 2,
    lastSeenAt: new Date(now.getTime() - 2 * 3600000).toISOString(),
    firstDetectedAt: new Date(now.getTime() - 30 * 86400000).toISOString(),
  },
  {
    id: 'loc-2',
    identifier: 'AKIA****WXYZ',
    integrationType: 'aws',
    locationType: 'access_key',
    path: 'iam/users/deploy-user',
    integrationName: 'AWS Prod',
    isLinked: false,
    substanceName: null,
    highestRiskSeverity: 'critical',
    riskCount: 1,
    lastSeenAt: new Date(now.getTime() - 1 * 3600000).toISOString(),
    firstDetectedAt: new Date(now.getTime() - 60 * 86400000).toISOString(),
  },
  {
    id: 'loc-3',
    identifier: 'sa-prod@project.iam',
    integrationType: 'gcp',
    locationType: 'service_account',
    path: 'projects/my-project/serviceAccounts',
    integrationName: 'GCP Production',
    isLinked: true,
    substanceName: 'Production SA',
    highestRiskSeverity: null,
    riskCount: 0,
    lastSeenAt: new Date(now.getTime() - 24 * 3600000).toISOString(),
    firstDetectedAt: new Date(now.getTime() - 90 * 86400000).toISOString(),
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

export const NarrowViewport: Story = {
  args: {
    items: sampleItems,
  },
  decorators: [
    (Story) => (
      <div className="max-w-md">
        <Story />
      </div>
    ),
  ],
}

export const LongPaths: Story = {
  args: {
    items: [
      {
        ...sampleItems[0] as LocationItem,
        path: 'my-very-long-organization/my-very-long-repository-name/.github/workflows/deploy-production-environment.yml',
      },
      {
        ...sampleItems[1] as LocationItem,
        identifier: 'AKIA_VERY_LONG_ACCESS_KEY_IDENTIFIER_WXYZ',
        path: 'iam/users/very-long-deploy-user-name-for-production/access-keys',
      },
    ],
  },
}
