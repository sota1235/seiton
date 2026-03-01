import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AddLocationDialog } from './add-location-dialog'

const mockUnlinkedLocations = [
  {
    id: 'loc-1',
    identifier: 'ghp_****efgh',
    integrationType: 'github',
    path: 'my-org/api/.github/workflows/deploy.yml',
    lastSeenAt: new Date().toISOString(),
    isLinked: false,
    locationType: 'secret',
    integrationName: 'GitHub',
    substanceName: null,
    highestRiskSeverity: null,
    riskCount: 0,
    firstDetectedAt: new Date().toISOString(),
  },
  {
    id: 'loc-2',
    identifier: 'AKIA****MNOP',
    integrationType: 'aws',
    path: 'my-org/infra/terraform/variables.tf',
    lastSeenAt: new Date().toISOString(),
    isLinked: false,
    locationType: 'secret',
    integrationName: 'AWS',
    substanceName: null,
    highestRiskSeverity: null,
    riskCount: 0,
    firstDetectedAt: new Date().toISOString(),
  },
  {
    id: 'loc-3',
    identifier: 'sa-key-****wxyz',
    integrationType: 'gcp',
    path: 'my-org/backend/config/service-account.json',
    lastSeenAt: new Date().toISOString(),
    isLinked: false,
    locationType: 'secret',
    integrationName: 'GCP',
    substanceName: null,
    highestRiskSeverity: null,
    riskCount: 0,
    firstDetectedAt: new Date().toISOString(),
  },
]

const meta = {
  title: 'Dashboard/Inventory/SubstanceDetail/AddLocationDialog',
  component: AddLocationDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    onClose: () => {},
    substanceId: 'sub-1',
    onLinked: () => {},
  },
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/inventory/locations')) {
        return new Response(JSON.stringify({ items: mockUnlinkedLocations }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/links') || url.includes('/manual-locations')) {
        return new Response(JSON.stringify({ success: true }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return originalFetch(input)
    }
    return () => {
      globalThis.fetch = originalFetch
    }
  },
  decorators: [
    (Story) => (
      <div className="relative min-h-[600px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AddLocationDialog>

export default meta
type Story = StoryObj<typeof meta>

export const ExistingTab: Story = {}

export const ManualTab: Story = {
  play: async ({ canvasElement }) => {
    const tabButton = canvasElement.querySelector('button:nth-child(2)') as HTMLButtonElement
    tabButton?.click()
  },
}

export const EmptyLocations: Story = {
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/inventory/locations')) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return originalFetch(input)
    }
    return () => {
      globalThis.fetch = originalFetch
    }
  },
}

export const Closed: Story = {
  args: {
    open: false,
  },
}
