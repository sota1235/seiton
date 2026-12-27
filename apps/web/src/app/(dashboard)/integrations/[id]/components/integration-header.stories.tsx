import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { IntegrationHeader } from './integration-header'
import { IntegrationScanProvider } from './integration-scan-provider'

const meta = {
  title: 'Dashboard/Integrations/Detail/IntegrationHeader',
  component: IntegrationHeader,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <IntegrationScanProvider integrationId="int_test001" updatedAt="2026-09-02T04:08:00Z" lastScannedAt="2026-09-02T04:08:00Z">
        <Story />
      </IntegrationScanProvider>
    ),
  ],
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ ok: true, candidates: [], approved: [], dismissed: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    return () => {
      globalThis.fetch = originalFetch
    }
  },
} satisfies Meta<typeof IntegrationHeader>

export default meta
type Story = StoryObj<typeof meta>

const baseIntegration = {
  id: 'int_test001',
  type: 'github',
  status: 'active',
  displayName: 'GitHub (my-org)',
  lastScannedAt: '2026-09-02T04:08:00Z',
}

export const GitHubAdmin: Story = {
  args: {
    integration: baseIntegration,
    latestScanLog: { status: 'success', startedAt: '2026-09-02T04:08:00Z' },
    canScan: true,
    canUpdate: true,
    canViewScanLogs: true,
  },
}

/** 1Password は「同期対象を管理する」が加わり、未承認候補の件数をバッジで示す */
export const OnePasswordWithPending: Story = {
  args: {
    integration: { ...baseIntegration, id: 'int_test002', type: 'onepassword', displayName: '1Password' },
    latestScanLog: { status: 'success', startedAt: '2026-09-01T08:00:00Z' },
    onePasswordInfo: { syncTag: 'seiton', accountUrl: null },
    onePasswordPendingCount: 3,
    canScan: true,
    canUpdate: true,
    canViewScanLogs: true,
  },
}

/** 最新の実行が失敗: 最終スキャン（鮮度）を残したまま失敗をスキャン履歴へのリンクで併記する */
export const LastScanFailed: Story = {
  args: {
    integration: { ...baseIntegration, status: 'error', lastScannedAt: '2026-08-30T02:00:00Z' },
    latestScanLog: { status: 'failed', startedAt: '2026-09-02T02:00:00Z' },
    canScan: true,
    canUpdate: true,
    canViewScanLogs: true,
  },
}

/** member: 操作ボタンは出ない */
export const MemberView: Story = {
  args: {
    integration: baseIntegration,
    latestScanLog: { status: 'success', startedAt: '2026-09-02T04:08:00Z' },
    canScan: false,
    canUpdate: false,
    canViewScanLogs: false,
  },
}

/** 切断済み: 記録の参照のみで操作は出ない */
export const Disconnected: Story = {
  args: {
    integration: { ...baseIntegration, status: 'disconnected' },
    latestScanLog: { status: 'success', startedAt: '2026-08-01T02:00:00Z' },
    canScan: true,
    canUpdate: true,
    canViewScanLogs: true,
  },
}
