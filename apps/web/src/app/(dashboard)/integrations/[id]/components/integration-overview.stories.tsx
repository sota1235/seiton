import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import type { IntegrationInfoBundle } from '../../integration-info'
import { IntegrationOverview } from './integration-overview'
import { IntegrationScanProvider } from './integration-scan-provider'

const meta = {
  title: 'Dashboard/Integrations/Detail/IntegrationOverview',
  component: IntegrationOverview,
  tags: ['autodocs'],
  args: { awsExternalId: 'org_test001', ownerLabelKeys: { team: 'team', admin: 'owner' } },
  decorators: [
    (Story) => (
      <IntegrationScanProvider integrationId="int_test001" updatedAt="2026-09-02T04:08:00Z" lastScannedAt={null}>
        <Story />
      </IntegrationScanProvider>
    ),
  ],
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
} satisfies Meta<typeof IntegrationOverview>

export default meta
type Story = StoryObj<typeof meta>

/** 種別に該当しないキーを null で埋める */
function bundle(info: Partial<IntegrationInfoBundle>): IntegrationInfoBundle {
  return {
    gitHubInfo: null,
    gcpInfo: null,
    cloudflareInfo: null,
    awsInfo: null,
    onePasswordInfo: null,
    devinInfo: null,
    gitHubIssuesInfo: null,
    anthropicInfo: null,
    ...info,
  }
}

const baseIntegration = {
  id: 'int_test001',
  type: 'github',
  status: 'active',
  displayName: 'GitHub (my-org)',
  lastError: null,
}

export const GitHubAdmin: Story = {
  args: {
    integration: baseIntegration,
    info: bundle({ gitHubInfo: { appId: '123456', installationId: '78901234' } }),
    hasCredential: true,
    managedCredentialId: 'cred_test001',
    canUpdate: true,
    canDelete: true,
  },
}

export const GitHubCredentialMissing: Story = {
  args: {
    ...GitHubAdmin.args,
    hasCredential: false,
    managedCredentialId: null,
  },
}

export const GCPWithOrganization: Story = {
  args: {
    integration: { ...baseIntegration, id: 'int_test002', type: 'gcp', displayName: 'Google Cloud (production)' },
    info: bundle({
      gcpInfo: {
        organizationId: '123456789012',
        organizationDisplayName: 'My Company',
        projectId: null,
        serviceAccountEmail: 'seiton-scanner@my-project.iam.gserviceaccount.com',
        serviceAccountUniqueId: '101308040572104320377',
        authMethod: 'impersonation',
      },
    }),
    hasCredential: true,
    managedCredentialId: 'cred_test002',
    canUpdate: true,
    canDelete: true,
  },
}

/** AWS はキーを預からないため認証情報の行はロール連携の表示になり、接続設定を編集できる */
export const AWSWithRole: Story = {
  args: {
    integration: { ...baseIntegration, id: 'int_test003', type: 'aws', displayName: 'AWS (production)' },
    info: bundle({ awsInfo: { roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner', regions: ['ap-northeast-1', 'us-east-1'] } }),
    hasCredential: false,
    managedCredentialId: null,
    canUpdate: true,
    canDelete: true,
  },
}

export const AnthropicKeyless: Story = {
  args: {
    integration: { ...baseIntegration, id: 'int_test005', type: 'anthropic', displayName: 'Claude' },
    info: bundle({
      anthropicInfo: {
        organizationId: '12345678-90ab-cdef-1234-567890abcdef',
        federationRuleId: 'fdrl_01AbCdEfGhIjKlMnOpQrStUv',
        serviceAccountEmail: 'tenant-p0jyio79i0qly0mx28lepbw@seiton-agents-staging.iam.gserviceaccount.com',
      },
    }),
    hasCredential: true,
    managedCredentialId: null,
    canUpdate: true,
    canDelete: true,
  },
}

export const OnePassword: Story = {
  args: {
    integration: { ...baseIntegration, id: 'int_test004', type: 'onepassword', displayName: '1Password' },
    info: bundle({ onePasswordInfo: { syncTag: 'seiton', accountUrl: 'https://my-team.1password.com' } }),
    hasCredential: true,
    managedCredentialId: 'cred_test004',
    canUpdate: true,
    canDelete: true,
  },
}

export const Cloudflare: Story = {
  args: {
    integration: { ...baseIntegration, id: 'int_test005', type: 'cloudflare', displayName: 'Cloudflare' },
    info: bundle({ cloudflareInfo: { accountId: '0123456789abcdef0123456789abcdef' } }),
    hasCredential: true,
    managedCredentialId: 'cred_test005',
    canUpdate: true,
    canDelete: true,
  },
}

/** 直近のスキャンがエラー: 先頭にエラー内容を表示する */
export const WithScanError: Story = {
  args: {
    ...GitHubAdmin.args,
    integration: { ...baseIntegration, status: 'error', lastError: 'Rate limit exceeded' },
  },
}

/** member: 変更・切断の操作は出ない */
export const MemberView: Story = {
  args: {
    ...GitHubAdmin.args,
    canUpdate: false,
    canDelete: false,
  },
}

/** 切断済み: 記録の参照のみ */
export const Disconnected: Story = {
  args: {
    ...GitHubAdmin.args,
    integration: { ...baseIntegration, status: 'disconnected' },
    hasCredential: false,
  },
}

export const GitHubIssues: Story = {
  args: {
    ...GitHubAdmin.args,
    integration: { ...baseIntegration, type: 'github_issues', displayName: 'GitHub Issues' },
    info: bundle({
      gitHubIssuesInfo: { appId: '123456', installationId: '78901234', repository: 'my-org/security-tasks' },
    }),
    issueRules: [
      { team: { id: 'team_1', name: 'Platform' }, labels: ['security', 'team:platform'] },
      { team: null, labels: ['security', 'needs-triage'] },
    ],
  },
}

export const GitHubIssuesSyncError: Story = {
  args: {
    ...GitHubIssues.args,
    integration: {
      ...baseIntegration,
      type: 'github_issues',
      displayName: 'GitHub Issues',
      lastError: 'この Installation ID の GitHub App が見つかりません',
    },
    issueRules: [],
  },
}
