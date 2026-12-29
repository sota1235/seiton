import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '@seiton/db/constants'
import { AuditHistorySection, AuditLogList } from './audit-history-section'
import type { AuditLogEntry } from './audit-history-section'

const meta = {
  title: 'Dashboard/Inventory/Detail/AuditHistorySection',
  component: AuditHistorySection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AuditHistorySection>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const sampleLogs: AuditLogEntry[] = [
  {
    id: 'log-1',
    actorType: 'user',
    actorId: 'user-1',
    actorName: '山田太郎',
    action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
    resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
    resourceId: 'sub-1',
    before: { purpose: '旧用途' },
    after: { purpose: 'CI/CD デプロイ用' },
    createdAt: new Date(now.getTime() - 2 * 3600000).toISOString(),
  },
  {
    id: 'log-2',
    actorType: 'user',
    actorId: 'user-1',
    actorName: '山田太郎',
    action: AUDIT_ACTIONS.ENRICHMENT_CREATE,
    resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
    resourceId: 'sub-1',
    before: null,
    after: { serviceName: 'Deploy Bot', keyType: 'pat', linkedLocationCount: 3 },
    createdAt: new Date(now.getTime() - 10 * 86400000).toISOString(),
  },
  {
    id: 'log-4',
    actorType: 'api_token',
    actorId: 'user-1',
    actorName: '山田太郎',
    apiTokenName: 'claude-code on macbook',
    action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
    resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
    resourceId: 'sub-1',
    before: { lastRotatedAt: null },
    after: { lastRotatedAt: now.toISOString() },
    createdAt: new Date(now.getTime() - 3600000).toISOString(),
  },
  {
    id: 'log-5',
    actorType: 'user',
    actorId: 'user-1',
    actorName: '山田太郎',
    action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_ADD,
    resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
    resourceId: 'sub-1',
    before: null,
    after: { userId: 'user-2' },
    references: { 'user-2': '鈴木花子' },
    createdAt: new Date(now.getTime() - 20 * 86400000).toISOString(),
  },
  {
    id: 'log-6',
    actorType: 'user',
    actorId: 'user-1',
    actorName: '山田太郎',
    action: AUDIT_ACTIONS.NHI_LINK_DELETE,
    resourceType: RESOURCE_TYPES.NHI_LINK,
    resourceId: 'link-1',
    before: { credentialId: 'sub-1', locationId: 'loc-deleted' },
    after: null,
    references: {},
    createdAt: new Date(now.getTime() - 25 * 86400000).toISOString(),
  },
  {
    id: 'log-3',
    actorType: 'system',
    actorId: null,
    action: AUDIT_ACTIONS.RISK_DETECT,
    resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
    resourceId: 'loc-1',
    before: null,
    after: { severity: 'high', policyName: '過剰権限' },
    createdAt: new Date(now.getTime() - 30 * 86400000).toISOString(),
  },
]

export const WithLogs: Story = {
  args: { logs: sampleLogs },
}

export const NoLogs: Story = {
  args: { logs: [] },
}

/** 複数の接続の履歴。データごと削除した接続には詳細ページがないため、リンクにしない */
export const Integrations: Story = {
  args: { logs: [] },
  render: () => (
    <AuditLogList
      showIntegration
      logs={[
        {
          id: 'int-log-1',
          actorType: 'user',
          actorId: 'user-1',
          actorName: '山田太郎',
          action: AUDIT_ACTIONS.INTEGRATION_DISCONNECT,
          resourceType: RESOURCE_TYPES.INTEGRATION,
          resourceId: 'int-1',
          before: { displayName: 'GitHub（検証用）' },
          after: { deleteAssociatedData: true, deletedCredentials: 3, deletedLocations: 12 },
          integration: { id: 'int-1', name: 'GitHub（検証用）', exists: false },
          createdAt: now.toISOString(),
        },
        {
          id: 'int-log-2',
          actorType: 'user',
          actorId: 'user-1',
          actorName: '山田太郎',
          action: AUDIT_ACTIONS.INTEGRATION_CONFIG_UPDATE,
          resourceType: RESOURCE_TYPES.INTEGRATION,
          resourceId: 'int-2',
          before: { config: { regions: ['ap-northeast-1'] } },
          after: { config: { regions: 'all' } },
          integration: { id: 'int-2', name: 'AWS 本番', exists: true },
          createdAt: now.toISOString(),
        },
      ]}
    />
  ),
}
