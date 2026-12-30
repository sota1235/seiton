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
    name: null,
    identifier: 'ghp_****abcd',
    serviceName: 'GitHub',
    path: 'my-org/frontend/.github/workflows/ci.yml',
    lastSeenAt: new Date(now.getTime() - 3 * 3600000).toISOString(),
  },
  {
    id: 'loc-2',
    name: null,
    identifier: 'ghp_****abcd',
    serviceName: 'GitHub',
    path: 'my-org/backend/.github/workflows/deploy.yml',
    lastSeenAt: new Date(now.getTime() - 12 * 3600000).toISOString(),
  },
  {
    id: 'loc-3',
    name: null,
    identifier: 'AKIA****WXYZ',
    serviceName: 'AWS',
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
        name: null,
        identifier:
          'ghs_veryLongServiceAccountTokenIdentifier1234567890abcdefghijklmnopqrstuvwxyz',
        serviceName: 'GitHub',
        path: 'my-org/very-long-repository-name/.github/workflows/ci.yml',
        lastSeenAt: new Date(now.getTime() - 3 * 3600000).toISOString(),
      },
      {
        id: 'loc-long-2',
        name: null,
        identifier:
          'projects/my-gcp-project-production/serviceAccounts/my-very-long-service-account-name@my-gcp-project-production.iam.gserviceaccount.com',
        serviceName: 'Google Cloud',
        path: 'my-org/infra/terraform/environments/production/service-accounts.tf',
        lastSeenAt: new Date(now.getTime() - 48 * 3600000).toISOString(),
      },
      {
        id: 'loc-short',
        name: null,
        identifier: 'AKIA****WXYZ',
        serviceName: 'AWS',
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

/**
 * モバイル幅（375px 端末の実効コンテンツ幅）での表示。
 * 以前は識別子だけが縮小可能な要素だったため、break-all と相まって
 * 1 文字ずつ折り返して崩れていた。
 */
export const MobileWidth: Story = {
  decorators: [
    (Story) => (
      <div className="w-[343px]">
        <Story />
      </div>
    ),
  ],
  args: {
    locations: [
      {
        id: 'loc-mobile-1',
        name: null,
        identifier: 'github_repo_secret:sota1235/sota1235-mf-daily-report/API_TOKEN',
        serviceName: 'GitHub',
        path: 'sota1235/sota1235-mf-daily-report',
        lastSeenAt: new Date(now.getTime() - 3 * 3600000).toISOString(),
      },
      {
        id: 'loc-mobile-2',
        name: null,
        identifier: 'AKIA****WXYZ',
        serviceName: 'AWS',
        path: 'my-org/backend/config.yml',
        lastSeenAt: new Date(now.getTime() - 24 * 3600000).toISOString(),
      },
    ],
    onUnlink: (locationId: string) => console.log('unlink', locationId),
  },
}
