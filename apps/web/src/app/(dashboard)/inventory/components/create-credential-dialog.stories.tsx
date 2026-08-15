import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { getPermissions } from '@seiton/shared'
import { PermissionProvider } from '@/components/auth/permission-provider'
import { CreateCredentialDialog } from './create-credential-dialog'

const mockTeams = [
  { id: 'team-1', name: 'Platform' },
  { id: 'team-2', name: 'SRE' },
  { id: 'team-3', name: 'Backend' },
]

const mockUsers = [
  { id: 'user-1', name: '山田 太郎', email: 'yamada@example.com' },
  { id: 'user-2', name: '佐藤 花子', email: 'sato@example.com' },
  { id: 'user-3', name: '鈴木 一郎', email: 'suzuki@example.com' },
]

const mockServices = [
  {
    id: 'svc-1',
    name: 'GitHub',
    keyTypes: [
      { id: 'kt-1', name: 'PAT (classic)' },
      { id: 'kt-2', name: 'Deploy Key' },
    ],
  },
  {
    id: 'svc-2',
    name: 'AWS',
    keyTypes: [{ id: 'kt-3', name: 'IAM Access Key' }],
  },
]

const meta = {
  title: 'Dashboard/Inventory/CreateCredentialDialog',
  component: CreateCredentialDialog,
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
      if (url.includes('/api/teams')) {
        return new Response(JSON.stringify({ items: mockTeams }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/settings/services')) {
        return new Response(JSON.stringify({ services: mockServices }), {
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
      <PermissionProvider role="admin" permissions={getPermissions('admin')}>
        <div className="relative min-h-[600px]">
          <Story />
        </div>
      </PermissionProvider>
    ),
  ],
} satisfies Meta<typeof CreateCredentialDialog>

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
