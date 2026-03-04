import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CreateSubstanceDialog } from './create-substance-dialog'

const mockTeams = [
  { id: 'team-1', name: 'Platform' },
  { id: 'team-2', name: 'SRE' },
  { id: 'team-3', name: 'Backend' },
]

const meta = {
  title: 'Dashboard/Inventory/CreateSubstanceDialog',
  component: CreateSubstanceDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    onClose: () => {},
    onSubmit: async () => {},
    isSubmitting: false,
  },
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/teams')) {
        return new Response(JSON.stringify({ items: mockTeams }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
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
} satisfies Meta<typeof CreateSubstanceDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Submitting: Story = {
  args: {
    isSubmitting: true,
  },
}

export const Closed: Story = {
  args: {
    open: false,
  },
}
