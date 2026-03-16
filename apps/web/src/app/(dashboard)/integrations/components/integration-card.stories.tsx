import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import type { ReactNode } from 'react'
import { getPermissions } from '@seiton/shared'
import { PermissionProvider } from '@/components/auth/permission-provider'
import { IntegrationCard } from './integration-card'
import type { GitHubAppInfo } from '../page'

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

const gitHubAppInfo: GitHubAppInfo = {
  appName: 'seiton-dev',
  appSlug: 'seiton-dev',
  orgName: 'my-org',
}

export const GitHubActive: Story = {
  args: {
    integration: { ...baseIntegration },
    gitHubAppInfo,
  },
}

export const GitHubNotScanned: Story = {
  args: {
    integration: {
      ...baseIntegration,
      lastScannedAt: null,
    },
    gitHubAppInfo,
  },
}

export const NonGitHub: Story = {
  args: {
    integration: {
      ...baseIntegration,
      id: 'int_test002',
      type: 'aws',
      displayName: 'AWS (production)',
    },
    gitHubAppInfo: null,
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
    gitHubAppInfo,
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
    gitHubAppInfo: null,
    gcpInfo: {
      organizationId: '123456789012',
      organizationDisplayName: 'My Company',
      projectId: null,
      serviceAccountEmail: 'seiton-scanner@my-project.iam.gserviceaccount.com',
    },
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
    gitHubAppInfo: null,
    gcpInfo: {
      organizationId: null,
      organizationDisplayName: null,
      projectId: 'my-project-staging',
      serviceAccountEmail: 'seiton-scanner@my-project-staging.iam.gserviceaccount.com',
    },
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
    gitHubAppInfo: null,
    gcpInfo: null,
  },
}

export const MemberView: Story = {
  decorators: [memberDecorator],
  args: {
    integration: { ...baseIntegration },
    gitHubAppInfo,
  },
}

export const MemberViewNonGitHub: Story = {
  decorators: [memberDecorator],
  args: {
    integration: {
      ...baseIntegration,
      id: 'int_test002',
      type: 'aws',
      displayName: 'AWS (production)',
    },
    gitHubAppInfo: null,
  },
}
