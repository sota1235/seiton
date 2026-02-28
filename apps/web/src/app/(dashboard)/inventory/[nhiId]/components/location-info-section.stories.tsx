import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LocationInfoSection } from './location-info-section'
import type { LocationInfo } from './location-info-section'

const meta = {
  title: 'Dashboard/Inventory/Detail/LocationInfoSection',
  component: LocationInfoSection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof LocationInfoSection>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const baseLocation: LocationInfo = {
  id: 'loc-1',
  identifier: 'ghp_****abcd',
  integrationType: 'github',
  locationType: 'secret',
  path: 'my-org/api-server/.github/workflows/deploy.yml',
  rawMetadata: null,
  setterEmail: 'dev@example.com',
  firstDetectedAt: new Date(now.getTime() - 30 * 86400000).toISOString(),
  lastSeenAt: new Date(now.getTime() - 2 * 3600000).toISOString(),
  integrationName: 'GitHub App',
}

export const Default: Story = {
  args: { location: baseLocation },
}

export const WithoutSetter: Story = {
  args: {
    location: { ...baseLocation, setterEmail: null },
  },
}

export const LongIdentifier: Story = {
  args: {
    location: {
      ...baseLocation,
      identifier: 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
    },
  },
}

export const AWS: Story = {
  args: {
    location: {
      ...baseLocation,
      identifier: 'AKIA****WXYZ',
      integrationType: 'aws',
      locationType: 'access_key',
      path: 'iam/users/deploy-user',
      integrationName: 'AWS Prod',
    },
  },
}
