import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { getPermissions } from '@seiton/shared'
import { PermissionProvider } from '@/components/auth/permission-provider'
import { CredentialFields, EMPTY_CREDENTIAL_FIELDS } from './credential-fields'

const mockTeams = [
  { id: 'team-1', name: 'Platform' },
  { id: 'team-2', name: 'SRE' },
]

const mockServices = [
  {
    id: 'svc-1',
    name: 'GitHub',
    keyTypes: [
      { id: 'kt-1', name: 'PAT (classic)' },
      { id: 'kt-2', name: 'Deploy Key' },
    ],
    locationTypes: [],
  },
  {
    id: 'svc-2',
    name: 'AWS',
    keyTypes: [{ id: 'kt-3', name: 'IAM Access Key' }],
    locationTypes: [],
  },
]

const mockUsers = [
  { id: 'user-1', name: '田中太郎', email: 'tanaka@example.com' },
  { id: 'user-2', name: '鈴木花子', email: 'suzuki@example.com' },
]

const meta = {
  title: 'Dashboard/Inventory/CredentialFields',
  component: CredentialFields,
  tags: ['autodocs'],
  args: {
    values: EMPTY_CREDENTIAL_FIELDS,
    onChange: fn(),
    adminUserIds: ['user-1'],
    onAdminUserIdsChange: fn(),
    users: mockUsers,
    currentUserId: 'user-1',
  },
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/teams')) {
        return Response.json({ items: mockTeams })
      }
      if (url.includes('/api/settings/services')) {
        return Response.json({ services: mockServices })
      }
      if (url.includes('/api/users')) {
        return Response.json({ items: mockUsers, currentUserId: 'user-1' })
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
        <div className="max-w-2xl space-y-4">
          <Story />
        </div>
      </PermissionProvider>
    ),
  ],
} satisfies Meta<typeof CredentialFields>

export default meta
type Story = StoryObj<typeof meta>

/** 既定値としてログイン中のユーザーが管理者に入っている状態 */
export const Default: Story = {}

export const Filled: Story = {
  args: {
    values: {
      name: '本番デプロイ用 GitHub PAT',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      purpose: 'CI/CD デプロイ用',
      permissions: 'repo, admin:org',
      ownerTeamId: 'team-1',
      sensitivityLevel: 'high',
      rotationPeriodDays: '90',
      identifierHint: 'abcd',
    },
    adminUserIds: ['user-1', 'user-2'],
  },
}

/** ユーザー一覧を取得できなかった場合。作成自体は続行でき、作成者が管理者になる */
export const UsersFetchError: Story = {
  args: {
    users: [],
    currentUserId: null,
    adminUserIds: undefined,
    usersError: 'ユーザー一覧の取得に失敗しました',
  },
}
