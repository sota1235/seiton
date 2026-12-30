import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { getPermissions } from '@seiton/shared'
import { PermissionProvider } from '@/components/auth/permission-provider'
import { LocationEditForm } from './location-edit-form'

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
    name: '1Password',
    isPreset: true,
    keyTypes: [],
    locationTypes: [{ id: 'ltype-3', name: 'Vault Item' }],
  },
]

const meta = {
  title: 'Dashboard/Inventory/Detail/LocationEditForm',
  component: LocationEditForm,
  tags: ['autodocs'],
  args: {
    initialData: {
      name: '',
      identifier: 'ghp_****abcd',
      serviceId: 'lsvc-1',
      typeId: 'ltype-1',
      note: 'デプロイ用に発行',
    },
    initialServiceName: 'GitHub',
    initialTypeName: 'Repository Secret',
    onSubmit: async (): Promise<string | null> => null,
    onCancel: () => {},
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
      return originalFetch(input)
    }
    return () => {
      globalThis.fetch = originalFetch
    }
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
} satisfies Meta<typeof LocationEditForm>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Submitting: Story = {
  args: {
    isSubmitting: true,
  },
}

/** スキャナ由来の Location は、名前だけを編集できる */
export const NameOnly: Story = {
  args: {
    nameOnly: true,
  },
}

/** 保存に失敗した場合は入力を保持したまま API が返した理由を表示する */
export const SubmitError: Story = {
  args: {
    onSubmit: async () => '同じ識別子の location が既に存在します',
  },
}
