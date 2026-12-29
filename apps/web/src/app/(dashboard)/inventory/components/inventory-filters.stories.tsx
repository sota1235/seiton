import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { InventoryFilters } from './inventory-filters'

const meta = {
  title: 'Dashboard/Inventory/InventoryFilters',
  component: InventoryFilters,
  tags: ['autodocs'],
  args: {
    tab: 'credentials',
    locationFilters: { search: '', serviceId: '', typeId: '', linkStatus: '', status: '' },
    credentialFilters: { search: '', serviceId: '', typeId: '', status: '' },
    onLocationFilterChange: fn(),
    onCredentialFilterChange: fn(),
    services: [
      {
        id: 'svc-github',
        name: 'GitHub',
        types: [
          { id: 'type-1', name: 'Personal Access Token' },
          { id: 'type-2', name: 'Deploy Key' },
        ],
      },
      { id: 'svc-slack', name: 'Slack', types: [{ id: 'type-3', name: 'Bot Token' }] },
    ],
  },
} satisfies Meta<typeof InventoryFilters>

export default meta
type Story = StoryObj<typeof meta>

/** サービスを選ぶまで、キータイプは選べない */
export const Credential: Story = {}

export const CredentialServiceSelected: Story = {
  args: { credentialFilters: { search: '', serviceId: 'svc-github', typeId: 'type-2', status: '' } },
}

export const LocationServiceSelected: Story = {
  args: {
    tab: 'locations',
    locationFilters: { search: '', serviceId: 'svc-slack', typeId: '', linkStatus: 'unlinked', status: '' },
    services: [{ id: 'svc-slack', name: 'Slack', types: [{ id: 'type-4', name: 'App Setting' }] }],
  },
}
