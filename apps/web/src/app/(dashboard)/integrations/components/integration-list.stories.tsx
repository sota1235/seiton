import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { IntegrationList, type IntegrationListItem } from './integration-list'

const meta = {
  title: 'Dashboard/Integrations/IntegrationList',
  component: IntegrationList,
  tags: ['autodocs'],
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
} satisfies Meta<typeof IntegrationList>

export default meta
type Story = StoryObj<typeof meta>

const base = {
  status: 'active',
  updatedAt: '2026-09-02T04:08:00Z',
  lastScannedAt: '2026-09-02T04:08:00Z',
  usesStoredCredential: true,
  hasCredential: true,
  latestScanLog: { status: 'success', startedAt: '2026-09-02T04:08:00Z' },
}

const items: IntegrationListItem[] = [
  {
    ...base,
    id: 'int_gcp',
    type: 'gcp',
    displayName: 'Google Cloud',
    summary: [{ text: 'Google Cloud' }, { text: 'キーレス' }, { text: 'Organization 761723565559' }],
  },
  {
    ...base,
    id: 'int_1password',
    type: 'onepassword',
    displayName: '1Password',
    lastScannedAt: '2026-09-01T08:00:00Z',
    latestScanLog: { status: 'success', startedAt: '2026-09-01T08:00:00Z' },
    summary: [{ text: '1Password' }, { text: '同期タグ seiton' }, { text: '同期候補 3 件', emphasis: true }],
  },
  {
    ...base,
    id: 'int_github',
    type: 'github',
    status: 'error',
    displayName: 'GitHub (my-org)',
    lastScannedAt: '2026-08-30T02:00:00Z',
    latestScanLog: { status: 'failed', startedAt: '2026-09-02T02:00:00Z' },
    summary: [{ text: 'GitHub' }, { text: 'App ID 123456' }, { text: 'Installation ID 78901234' }],
  },
  {
    ...base,
    id: 'int_aws',
    type: 'aws',
    displayName: 'AWS (production)',
    lastScannedAt: null,
    latestScanLog: null,
    usesStoredCredential: false,
    hasCredential: false,
    summary: [{ text: 'AWS' }, { text: 'IAM ロール連携' }, { text: 'ap-northeast-1' }],
  },
  {
    ...base,
    id: 'int_cloudflare',
    type: 'cloudflare',
    displayName: 'Cloudflare',
    lastScannedAt: null,
    latestScanLog: null,
    hasCredential: false,
    summary: [{ text: 'Cloudflare' }, { text: 'Account ID 0123456789abcdef0123456789abcdef' }],
  },
]

/** admin: 行ごとに「スキャン実行」が出る。行全体が詳細ページへのリンク */
export const AdminView: Story = {
  args: { items, canScan: true },
}

/** member: 操作は出ず、状態の見渡しのみ */
export const MemberView: Story = {
  args: { items, canScan: false },
}

/** 最新の実行が実行中・一部失敗のケース */
export const InProgressAndPartial: Story = {
  args: {
    canScan: true,
    items: [
      {
        ...base,
        id: 'int_running',
        type: 'github',
        displayName: 'GitHub (running)',
        latestScanLog: { status: 'running', startedAt: new Date().toISOString() },
        summary: [{ text: 'GitHub' }],
      },
      {
        ...base,
        id: 'int_partial',
        type: 'gcp',
        displayName: 'Google Cloud (partial)',
        latestScanLog: { status: 'partial', startedAt: '2026-09-02T04:08:00Z' },
        summary: [{ text: 'Google Cloud' }, { text: 'Project my-project' }],
      },
    ],
  },
}
