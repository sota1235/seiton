import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { getPermissions } from '@seiton/shared'
import { PermissionProvider } from '@/components/auth/permission-provider'
import { AddLocationDialog } from './add-location-dialog'

const mockLocationServices = [
  {
    id: 'lsvc-1',
    name: 'GitHub',
    isPreset: true,
    keyTypes: [],
    locationTypes: [
      { id: 'ltype-1', name: 'Repository Secret' },
      { id: 'ltype-2', name: 'Organization Secret' },
    ],
  },
  {
    id: 'lsvc-2',
    name: '社内 Vault',
    isPreset: false,
    keyTypes: [],
    locationTypes: [{ id: 'ltype-3', name: 'KV エントリ' }],
  },
]

const mockUnlinkedLocations = [
  {
    id: 'loc-1',
    identifier: 'ghp_****efgh',
    service: { id: 'lsvc-1', name: 'GitHub' },
    type: { id: 'ltype-1', name: 'Repository Secret' },
    path: 'my-org/api/.github/workflows/deploy.yml',
    lastSeenAt: new Date().toISOString(),
    isLinked: false,
    integrationName: 'GitHub',
    credentialName: null,
    firstDetectedAt: new Date().toISOString(),
  },
  {
    id: 'loc-2',
    identifier: 'AKIA****MNOP',
    service: { id: 'lsvc-aws', name: 'AWS' },
    type: { id: 'ltype-aws', name: 'IAM Access Key' },
    path: 'my-org/infra/terraform/variables.tf',
    lastSeenAt: new Date().toISOString(),
    isLinked: false,
    integrationName: 'AWS',
    credentialName: null,
    firstDetectedAt: new Date().toISOString(),
  },
  {
    id: 'loc-3',
    identifier: 'sa-key-****wxyz',
    service: { id: 'lsvc-gcp', name: 'Google Cloud' },
    type: { id: 'ltype-gcp', name: 'Secret Manager' },
    path: 'my-org/backend/config/service-account.json',
    lastSeenAt: new Date().toISOString(),
    isLinked: false,
    integrationName: 'Google Cloud',
    credentialName: null,
    firstDetectedAt: new Date().toISOString(),
  },
]

const mockUsers = [
  { id: 'user-1', name: '山田 太郎', email: 'yamada@example.com' },
  { id: 'user-2', name: '佐藤 花子', email: 'sato@example.com' },
]

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/AddLocationDialog',
  component: AddLocationDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    onClose: () => {},
    credentialId: 'sub-1',
    onLinked: () => {},
  },
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/settings/services')) {
        return new Response(JSON.stringify({ services: mockLocationServices }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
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
      if (url.includes('/api/users')) {
        return new Response(JSON.stringify({ items: mockUsers, currentUserId: 'user-1' }), {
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
  decorators: [
    (Story) => (
      <PermissionProvider role="admin" permissions={getPermissions('admin')}>
        <div className="relative min-h-[600px]">
          <Story />
        </div>
      </PermissionProvider>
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
      if (url.includes('/api/settings/services')) {
        return new Response(JSON.stringify({ services: mockLocationServices }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/inventory/locations')) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/users')) {
        return new Response(JSON.stringify({ items: mockUsers, currentUserId: 'user-1' }), {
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
