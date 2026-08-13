import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { getPermissions } from '@seiton/shared'
import { PermissionProvider } from '@/components/auth/permission-provider'
import { EnrichmentForm } from './enrichment-form'

const meta = {
  title: 'Dashboard/Inventory/Detail/EnrichmentForm',
  component: EnrichmentForm,
  tags: ['autodocs'],
  args: {
    onSubmit: fn(),
    onCancel: fn(),
    isSubmitting: false,
    users: [
      { id: 'user-1', name: '田中太郎', email: 'tanaka@example.com' },
      { id: 'user-2', name: '鈴木花子', email: 'suzuki@example.com' },
      { id: 'user-3', name: '佐藤次郎', email: 'sato@example.com' },
    ],
    currentUserId: 'user-2',
  },
  decorators: [
    (Story) => (
      <PermissionProvider role="admin" permissions={getPermissions('admin')}>
        <div className="max-w-2xl">
          <Story />
        </div>
      </PermissionProvider>
    ),
  ],
} satisfies Meta<typeof EnrichmentForm>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Submitting: Story = {
  args: {
    isSubmitting: true,
  },
}

export const NoUsers: Story = {
  args: {
    users: [],
    currentUserId: null,
  },
}
