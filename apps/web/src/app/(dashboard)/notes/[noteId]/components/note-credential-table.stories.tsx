import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteCredentialTable } from './note-credential-table'

const meta = {
  title: 'Dashboard/Notes/NoteDetail/NoteCredentialTable',
  component: NoteCredentialTable,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-7xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteCredentialTable>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    credentials: [
      {
        id: 'cred-1',
        name: '決済 API の本番キー',
        serviceName: 'Stripe',
        keyTypeName: 'API Key',
        identifierHint: '1234',
        sensitivityLevel: 'critical',
        rotationPeriodDays: 90,
        lastRotatedAt: '2026-05-01T00:00:00Z',
        status: 'active',
        locationCount: 3,
      },
      {
        id: 'cred-2',
        name: null,
        serviceName: 'Stripe',
        keyTypeName: 'Webhook Secret',
        identifierHint: null,
        sensitivityLevel: 'high',
        rotationPeriodDays: null,
        lastRotatedAt: null,
        status: 'active',
        // Location 未登録 → 警告バッジが表示される
        locationCount: 0,
      },
      {
        id: 'cred-3',
        name: '決済 API の本番キー',
        serviceName: 'AWS',
        keyTypeName: 'IAM Access Key',
        identifierHint: 'WXYZ',
        sensitivityLevel: 'medium',
        rotationPeriodDays: 30,
        lastRotatedAt: '2026-07-20T00:00:00Z',
        status: 'archived',
        locationCount: 1,
      },
    ],
    onAdd: () => {},
    onRemove: () => {},
    isRemoving: false,
  },
}

export const Empty: Story = {
  args: {
    credentials: [],
    onAdd: () => {},
    onRemove: () => {},
    isRemoving: false,
  },
}

/**
 * システムノート（seiton インテグレーション認証情報）。
 * 接続中の管理 Credential は「×」がグレーアウトし、
 * ホバーで「手動で連携を解除できません」と表示される
 */
export const SystemNote: Story = {
  args: {
    isSystemNote: true,
    credentials: [
      {
        id: 'cred-managed',
        name: '決済 API の本番キー',
        serviceName: 'Google Cloud',
        keyTypeName: 'Service Account Key',
        identifierHint: 'abcdef0123456789abcdef0123456789abcdef01',
        sensitivityLevel: 'high',
        rotationPeriodDays: 90,
        lastRotatedAt: '2026-08-16T00:00:00Z',
        status: 'active',
        locationCount: 1,
        managedIntegration: { id: 'int-1', displayName: 'Google Cloud (production)' },
      },
      {
        // 切断後に通常化した Credential。こちらは外せる
        id: 'cred-released',
        name: '決済 API の本番キー',
        serviceName: 'Google Cloud',
        keyTypeName: 'Service Account Key',
        identifierHint: '0123456789abcdef0123456789abcdef01234567',
        sensitivityLevel: 'high',
        rotationPeriodDays: 90,
        lastRotatedAt: '2026-05-01T00:00:00Z',
        status: 'active',
        locationCount: 0,
        managedIntegration: null,
      },
    ],
    onAdd: () => {},
    onRemove: () => {},
    isRemoving: false,
  },
}
