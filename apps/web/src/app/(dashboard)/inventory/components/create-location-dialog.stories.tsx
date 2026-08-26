import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { getPermissions } from '@seiton/shared'
import { PermissionProvider } from '@/components/auth/permission-provider'
import { CreateLocationDialog } from './create-location-dialog'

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

const mockUsers = [
  { id: 'user-1', name: '山田 太郎', email: 'yamada@example.com' },
  { id: 'user-2', name: '佐藤 花子', email: 'sato@example.com' },
]

const meta = {
  title: 'Dashboard/Inventory/CreateLocationDialog',
  component: CreateLocationDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    onClose: () => {},
    onSubmit: async () => ({ ok: true }) as const,
    isSubmitting: false,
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
        <div className="relative min-h-[500px]">
          <Story />
        </div>
      </PermissionProvider>
    ),
  ],
} satisfies Meta<typeof CreateLocationDialog>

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
