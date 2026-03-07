import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LinkedLocationsSection } from './linked-locations-section'
import type { LinkedLocation } from './linked-locations-section'

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/LinkedLocationsSection',
  component: LinkedLocationsSection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof LinkedLocationsSection>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const sampleLocations: LinkedLocation[] = [
  {
    id: 'loc-1',
    identifier: 'ghp_****abcd',
    integrationType: 'github',
    path: 'my-org/frontend/.github/workflows/ci.yml',
    lastSeenAt: new Date(now.getTime() - 3 * 3600000).toISOString(),
  },
  {
    id: 'loc-2',
    identifier: 'ghp_****abcd',
    integrationType: 'github',
    path: 'my-org/backend/.github/workflows/deploy.yml',
    lastSeenAt: new Date(now.getTime() - 12 * 3600000).toISOString(),
  },
  {
    id: 'loc-3',
    identifier: 'AKIA****WXYZ',
    integrationType: 'aws',
    path: 'my-org/infra/terraform/main.tf',
    lastSeenAt: new Date(now.getTime() - 24 * 3600000).toISOString(),
  },
]

export const WithLocations: Story = {
  args: { locations: sampleLocations },
}

export const WithUnlinkButton: Story = {
  args: {
    locations: sampleLocations,
    onUnlink: (locationId: string) => console.log('unlink', locationId),
  },
}

export const LongIdentifier: Story = {
  args: {
    locations: [
      {
        id: 'loc-long-1',
        identifier:
          'ghs_veryLongServiceAccountTokenIdentifier1234567890abcdefghijklmnopqrstuvwxyz',
        integrationType: 'github',
        path: 'my-org/very-long-repository-name/.github/workflows/ci.yml',
        lastSeenAt: new Date(now.getTime() - 3 * 3600000).toISOString(),
      },
      {
        id: 'loc-long-2',
        identifier:
          'projects/my-gcp-project-production/serviceAccounts/my-very-long-service-account-name@my-gcp-project-production.iam.gserviceaccount.com',
        integrationType: 'gcp',
        path: 'my-org/infra/terraform/environments/production/service-accounts.tf',
        lastSeenAt: new Date(now.getTime() - 48 * 3600000).toISOString(),
      },
      {
        id: 'loc-short',
        identifier: 'AKIA****WXYZ',
        integrationType: 'aws',
        path: 'my-org/backend/config.yml',
        lastSeenAt: new Date(now.getTime() - 1 * 3600000).toISOString(),
      },
    ],
    onUnlink: (locationId: string) => console.log('unlink', locationId),
  },
}

export const NoLocations: Story = {
  args: { locations: [] },
}
