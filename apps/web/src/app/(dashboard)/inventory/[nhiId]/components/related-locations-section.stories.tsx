import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { RelatedLocationsSection } from './related-locations-section'
import type { RelatedLocation } from './related-locations-section'

const meta = {
  title: 'Dashboard/Inventory/Detail/RelatedLocationsSection',
  component: RelatedLocationsSection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof RelatedLocationsSection>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const sampleLocations: RelatedLocation[] = [
  {
    id: 'loc-2',
    name: null,
    identifier: 'ghp_****abcd',
    serviceName: 'GitHub',
    path: 'my-org/frontend/.github/workflows/ci.yml',
    lastSeenAt: new Date(now.getTime() - 3 * 3600000).toISOString(),
  },
  {
    id: 'loc-3',
    name: null,
    identifier: 'ghp_****abcd',
    serviceName: 'GitHub',
    path: 'my-org/backend/.github/workflows/deploy.yml',
    lastSeenAt: new Date(now.getTime() - 12 * 3600000).toISOString(),
  },
]

export const WithLocations: Story = {
  args: { locations: sampleLocations },
}

export const NoLocations: Story = {
  args: { locations: [] },
}
