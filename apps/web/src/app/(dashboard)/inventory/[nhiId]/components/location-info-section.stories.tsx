import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LocationInfoSection } from './location-info-section'
import type { LocationInfo } from './location-info-section'

const meta = {
  title: 'Dashboard/Inventory/Detail/LocationInfoSection',
  component: LocationInfoSection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof LocationInfoSection>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const baseLocation: LocationInfo = {
  id: 'loc-1',
  name: null,
  identifier: 'ghp_****abcd',
  service: { id: 'lsvc-gh', name: 'GitHub' },
  type: { id: 'ltype-1', name: 'Repository Secret' },
  path: 'my-org/api-server/.github/workflows/deploy.yml',
  configUrl: 'https://github.com/my-org/api-server/settings/secrets/actions',
  rawMetadata: null,
  setterEmail: 'dev@example.com',
  note: null,
  firstDetectedAt: new Date(now.getTime() - 30 * 86400000).toISOString(),
  lastSeenAt: new Date(now.getTime() - 2 * 3600000).toISOString(),
  integrationName: 'GitHub App',
  isManual: false,
}

export const Default: Story = {
  args: { location: baseLocation },
}

export const WithoutSetter: Story = {
  args: {
    location: { ...baseLocation, setterEmail: null },
  },
}

export const LongIdentifier: Story = {
  args: {
    location: {
      ...baseLocation,
      name: null,
      identifier: 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
    },
  },
}

/** 手動作成の Location。設定ページのリンクは持たず、Note を登録できる */
export const ManualWithNote: Story = {
  args: {
    location: {
      ...baseLocation,
      name: null,
      identifier: '社内 Vault / deploy-key',
      path: '',
      configUrl: null,
      setterEmail: null,
      note: 'デプロイ用に発行。四半期ごとにローテーションする',
      integrationName: null,
      isManual: true,
    },
  },
}

export const AWS: Story = {
  args: {
    location: {
      ...baseLocation,
      name: null,
      identifier: 'AKIA****WXYZ',
      service: { id: 'lsvc-aws', name: 'AWS' },
      type: { id: 'ltype-2', name: 'IAM Access Key' },
      path: 'iam/users/deploy-user',
      // AWS スキャナは未実装のため設定ページのリンクを持たない
      configUrl: null,
      integrationName: 'AWS Prod',
    },
  },
}

/** 設置先の API が無効化され、スキャナがアーカイブした Location */
export const ArchivedByDisabledApi: Story = {
  args: {
    location: {
      ...baseLocation,
      name: null,
      identifier: 'gcp_secret_manager:my-project/stripe-key',
      service: { id: 'lsvc-gcp', name: 'Google Cloud' },
      type: { id: 'ltype-3', name: 'Secret Manager' },
      path: 'my-project/stripe-key',
      integrationName: 'Google Cloud',
      archivedAt: '2026-12-01T00:00:00Z',
      archivedReason: 'api_disabled',
    },
  },
}
