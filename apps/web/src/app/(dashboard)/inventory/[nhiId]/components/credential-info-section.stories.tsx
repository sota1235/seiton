import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CredentialInfoSection } from './credential-info-section'
import type { CredentialInfo } from './credential-info-section'

const meta = {
  title: 'Dashboard/Inventory/Detail/CredentialInfoSection',
  component: CredentialInfoSection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CredentialInfoSection>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const baseCredential: CredentialInfo = {
  id: 'sub-1',
  service: { id: 'svc-1', name: 'Deploy Bot' },
  keyType: { id: 'kt-1', name: 'PAT' },
  purpose: 'CI/CD デプロイ用',
  permissions: { source: 'scanner', summary: 'read-write' },
  sensitivityLevel: 'high',
  ownerTeamName: 'Platform',
  ownerTeamId: 'team-1',
  identifierHint: 'abcd',
  configUrl: 'https://console.cloud.google.com/apis/credentials/key/abcd1234?project=my-project',
  lastRotatedAt: new Date(now.getTime() - 45 * 86400000).toISOString(),
  rotationPeriodDays: 90,
  status: 'active',
  enrichedAt: new Date(now.getTime() - 10 * 86400000).toISOString(),
  enrichmentSource: 'web',
  lastUsedAt: null,
}

export const WithCredential: Story = {
  args: { credential: baseCredential },
}

export const RotationDue: Story = {
  args: {
    credential: {
      ...baseCredential,
      lastRotatedAt: new Date(now.getTime() - 120 * 86400000).toISOString(),
      rotationPeriodDays: 90,
      createdAt: new Date(now.getTime() - 200 * 86400000).toISOString(),
    },
  },
}

export const RotationDueNeverRotated: Story = {
  args: {
    credential: {
      ...baseCredential,
      lastRotatedAt: null,
      rotationPeriodDays: 90,
      createdAt: new Date(now.getTime() - 120 * 86400000).toISOString(),
    },
  },
}

export const ExpiringSoon: Story = {
  args: {
    credential: {
      ...baseCredential,
      lastRotatedAt: new Date(now.getTime() - 70 * 86400000).toISOString(),
      issuerExpiresAt: new Date(now.getTime() + 12 * 86400000).toISOString(),
    },
  },
}

export const Expired: Story = {
  args: {
    credential: {
      ...baseCredential,
      issuerExpiresAt: new Date(now.getTime() - 3 * 86400000).toISOString(),
    },
  },
}

export const MinimalCredential: Story = {
  args: {
    credential: {
      ...baseCredential,
      purpose: null,
      permissions: null,
      ownerTeamName: null,
      ownerTeamId: null,
      identifierHint: null,
      configUrl: null,
      lastRotatedAt: null,
      rotationPeriodDays: null,
      enrichedAt: null,
      enrichmentSource: null,
    },
  },
}

/** スキャンで最終使用日時が取得できた場合 */
export const WithLastUsed: Story = {
  args: {
    credential: {
      ...baseCredential,
      lastUsedAt: '2026-08-01T12:00:00Z',
    },
  },
}

/** 使用記録がない鍵（未使用・取得対象外・権限不足のいずれか）。断定しない文言で表示する */
export const NeverUsed: Story = {
  args: {
    credential: {
      ...baseCredential,
      lastUsedAt: null,
    },
  },
}
