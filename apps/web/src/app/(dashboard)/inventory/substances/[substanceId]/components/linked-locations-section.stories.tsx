import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LinkedLocationsSection } from './linked-locations-section'
import type { LinkedLocation } from './linked-locations-section'

const meta = {
  title: 'Dashboard/Inventory/SubstanceDetail/LinkedLocationsSection',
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

export const NoLocations: Story = {
  args: { locations: [] },
}
