import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import type { ReactNode } from 'react'
import { getPermissions } from '@seiton/shared'
import { PermissionProvider } from '@/components/auth/permission-provider'
import { IntegrationCard } from './integration-card'

const adminDecorator = (Story: () => ReactNode) => (
  <PermissionProvider role="admin" permissions={getPermissions('admin')}>
    <Story />
  </PermissionProvider>
)

const memberDecorator = (Story: () => ReactNode) => (
  <PermissionProvider role="member" permissions={getPermissions('member')}>
    <Story />
  </PermissionProvider>
)

const meta = {
  title: 'Dashboard/Integrations/IntegrationCard',
  component: IntegrationCard,
  tags: ['autodocs'],
  decorators: [adminDecorator],
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    return () => {
      globalThis.fetch = originalFetch
    }
  },
} satisfies Meta<typeof IntegrationCard>

export default meta
type Story = StoryObj<typeof meta>

const baseIntegration = {
  id: 'int_test001',
  organizationId: 'org_test001',
  type: 'github' as const,
  status: 'active',
  displayName: 'GitHub (my-org)',
  config: {},
  lastScannedAt: new Date('2026-02-27T10:00:00Z'),
  errorCount: 0,
  lastError: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-02-27T10:00:00Z'),
}

export const GitHubActive: Story = {
  args: {
    integration: { ...baseIntegration },
    gitHubInfo: {
      appId: '123456',
      installationId: '78901234',
    },
    hasCredential: true,
  },
}

export const GitHubNotScanned: Story = {
  args: {
    integration: {
      ...baseIntegration,
      lastScannedAt: null,
    },
    hasCredential: false,
  },
}

export const AWSWithRole: Story = {
  args: {
    integration: {
      ...baseIntegration,
      id: 'int_test002',
      type: 'aws',
      displayName: 'AWS (production)',
    },
    awsInfo: {
      roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
      region: 'ap-northeast-1',
    },
  },
}

export const ErrorStatus: Story = {
  args: {
    integration: {
      ...baseIntegration,
      status: 'error',
      errorCount: 3,
      lastError: 'Rate limit exceeded',
    },
    hasCredential: true,
  },
}

export const GCPWithOrganization: Story = {
  args: {
    integration: {
      ...baseIntegration,
      id: 'int_test003',
      type: 'gcp',
      displayName: 'Google Cloud (production)',
    },
    gcpInfo: {
      organizationId: '123456789012',
      organizationDisplayName: 'My Company',
      projectId: null,
      serviceAccountEmail: 'seiton-scanner@my-project.iam.gserviceaccount.com',
      serviceAccountUniqueId: '101308040572104320377',
      authMethod: 'service_account_key',
    },
    hasCredential: true,
  },
}

export const GCPWithProject: Story = {
  args: {
    integration: {
      ...baseIntegration,
      id: 'int_test004',
      type: 'gcp',
      displayName: 'Google Cloud (staging)',
    },
    gcpInfo: {
      organizationId: null,
      organizationDisplayName: null,
      projectId: 'my-project-staging',
      serviceAccountEmail: 'seiton-scanner@my-project-staging.iam.gserviceaccount.com',
      serviceAccountUniqueId: '101308040572104320377',
      authMethod: 'service_account_key',
    },
    hasCredential: true,
  },
}

/** キーレス接続。切断手順の判別に使う認証方式がカードに表示される */
export const GCPKeyless: Story = {
  args: {
    integration: {
      ...baseIntegration,
      id: 'int_test010',
      type: 'gcp',
      displayName: 'Google Cloud (keyless)',
    },
    gcpInfo: {
      organizationId: '123456789012',
      organizationDisplayName: null,
      projectId: null,
      serviceAccountEmail: 'tenant-p0jyio79i0qly0mx28lepbw@seiton-agents-staging.iam.gserviceaccount.com',
      serviceAccountUniqueId: null,
      authMethod: 'impersonation',
    },
    hasCredential: true,
  },
}

export const CloudflareActive: Story = {
  args: {
    integration: {
      ...baseIntegration,
      id: 'int_test005',
      type: 'cloudflare',
      displayName: 'Cloudflare (production)',
    },
    cloudflareInfo: {
      accountId: '0123456789abcdef0123456789abcdef',
    },
    hasCredential: true,
  },
}

export const AnthropicActive: Story = {
  args: {
    integration: {
      ...baseIntegration,
      id: 'int_test006',
      type: 'anthropic',
      displayName: 'Claude (production)',
    },
    hasCredential: true,
  },
}

export const Disconnected: Story = {
  args: {
    integration: {
      ...baseIntegration,
      id: 'int_test003',
      type: 'gcp',
      status: 'disconnected',
      displayName: 'Google Cloud (staging)',
      lastScannedAt: null,
    },
    gcpInfo: null,
    hasCredential: false,
  },
}

export const LastScanSucceeded: Story = {
  args: {
    integration: { ...baseIntegration },
    hasCredential: true,
    latestScanLog: { status: 'success', startedAt: '2026-02-27T10:00:00Z' },
  },
}

/** 最終スキャンが失敗した場合、admin にはスキャン履歴へのリンクとして表示される */
export const LastScanFailed: Story = {
  args: {
    integration: { ...baseIntegration },
    hasCredential: true,
    latestScanLog: { status: 'failed', startedAt: '2026-02-27T10:00:00Z' },
  },
}

export const LastScanPartial: Story = {
  args: {
    integration: { ...baseIntegration },
    hasCredential: true,
    latestScanLog: { status: 'partial', startedAt: '2026-02-27T10:00:00Z' },
  },
}

/** member にはリンクなしのテキストとして表示される */
export const LastScanFailedMemberView: Story = {
  decorators: [memberDecorator],
  args: {
    integration: { ...baseIntegration },
    hasCredential: true,
    latestScanLog: { status: 'failed', startedAt: '2026-02-27T10:00:00Z' },
  },
}

export const MemberView: Story = {
  decorators: [memberDecorator],
  args: {
    integration: { ...baseIntegration },
    hasCredential: true,
  },
}

export const MemberViewAWS: Story = {
  decorators: [memberDecorator],
  args: {
    integration: {
      ...baseIntegration,
      id: 'int_test002',
      type: 'aws',
      displayName: 'AWS (production)',
    },
    awsInfo: {
      roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
      region: 'ap-northeast-1',
    },
  },
}

/**
 * 1Password はボタン数が最も多い（同期対象を管理が加わる）。
 * ボタン群を横並びに固定すると名前側が押し潰されて 1 文字ずつ改行されるため、
 * 名前とボタン群を 1 行に収められない幅ではボタン群が名前の下に折り返されることを確認する
 */
export const OnePasswordWithSyncTag: Story = {
  args: {
    integration: {
      ...baseIntegration,
      id: 'int_test004',
      type: 'onepassword',
      displayName: '1Password',
    },
    onePasswordInfo: {
      syncTag: 'seiton',
      accountUrl: null,
    },
    onePasswordPendingCount: 3,
    hasCredential: true,
    managedCredentialId: 'cred_test001',
    latestScanLog: {
      status: 'success',
      startedAt: '2026-09-01T08:00:00Z',
    },
  },
}
