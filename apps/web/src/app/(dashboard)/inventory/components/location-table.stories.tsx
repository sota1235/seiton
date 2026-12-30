import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LocationTable } from './location-table'
import type { LocationItem } from './location-table'

const meta = {
  title: 'Dashboard/Inventory/LocationTable',
  component: LocationTable,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-7xl">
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
    name: '本番デプロイ用の AWS キー',
    identifier: 'ghp_****abcd',
    service: { id: 'lsvc-gh', name: 'GitHub' },
    type: { id: 'ltype-1', name: 'Repository Secret' },
    path: 'my-org/api-server/.github/workflows/deploy.yml',
    integrationName: 'GitHub App',
    isLinked: true,
    credentialName: 'Deploy Bot',
    credentialCount: 1,
    lastSeenAt: new Date(now.getTime() - 2 * 3600000).toISOString(),
    firstDetectedAt: new Date(now.getTime() - 30 * 86400000).toISOString(),
  },
  {
    id: 'loc-2',
    name: null,
    identifier: 'AKIA****WXYZ',
    service: { id: 'lsvc-aws', name: 'AWS' },
    type: { id: 'ltype-2', name: 'IAM Access Key' },
    path: 'iam/users/deploy-user',
    integrationName: 'AWS Prod',
    isLinked: false,
    credentialName: null,
    credentialCount: 0,
    lastSeenAt: new Date(now.getTime() - 1 * 3600000).toISOString(),
    firstDetectedAt: new Date(now.getTime() - 60 * 86400000).toISOString(),
  },
  {
    id: 'loc-3',
    name: null,
    identifier: 'sa-prod@project.iam',
    service: { id: 'lsvc-gcp', name: 'Google Cloud' },
    type: { id: 'ltype-3', name: 'Service Account Key' },
    path: 'projects/my-project/serviceAccounts',
    integrationName: 'Google Cloud Production',
    isLinked: true,
    credentialName: 'Production SA',
    credentialCount: 1,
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
        name: null,
        identifier: 'AKIA_VERY_LONG_ACCESS_KEY_IDENTIFIER_WXYZ',
        path: 'iam/users/very-long-deploy-user-name-for-production/access-keys',
      },
    ],
  },
}
