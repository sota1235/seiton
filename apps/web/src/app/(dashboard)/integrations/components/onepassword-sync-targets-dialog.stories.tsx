import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { OnePasswordSyncTargetsDialog, type OnePasswordSyncTarget } from './onepassword-sync-targets-dialog'

const targets: OnePasswordSyncTarget[] = [
  {
    id: 'target-pending-1',
    vaultId: 'vault-1',
    vaultName: 'Infra',
    itemId: 'item-1',
    itemTitle: 'Stripe API Key (production)',
    status: 'pending',
    firstDetectedAt: '2026-08-20T00:00:00.000Z',
    lastSeenAt: '2026-08-22T00:00:00.000Z',
    warnings: { notFound: false, tagMissing: false },
  },
  {
    id: 'target-pending-2',
    vaultId: 'vault-1',
    vaultName: 'Infra',
    itemId: 'item-2',
    itemTitle: 'Datadog API Key',
    status: 'pending',
    firstDetectedAt: '2026-08-21T00:00:00.000Z',
    lastSeenAt: '2026-08-22T00:00:00.000Z',
    warnings: { notFound: false, tagMissing: false },
  },
  {
    id: 'target-approved-1',
    vaultId: 'vault-1',
    vaultName: 'Infra',
    itemId: 'item-3',
    itemTitle: 'GitHub PAT (CI)',
    status: 'approved',
    firstDetectedAt: '2026-08-10T00:00:00.000Z',
    lastSeenAt: '2026-08-22T00:00:00.000Z',
    warnings: { notFound: false, tagMissing: false },
  },
  {
    id: 'target-approved-2',
    vaultId: 'vault-2',
    vaultName: 'Shared',
    itemId: 'item-4',
    itemTitle: 'Slack Bot Token',
    status: 'approved',
    firstDetectedAt: '2026-08-10T00:00:00.000Z',
    lastSeenAt: '2026-08-22T00:00:00.000Z',
    warnings: { notFound: false, tagMissing: true },
  },
  {
    id: 'target-approved-3',
    vaultId: 'vault-2',
    vaultName: 'Shared',
    itemId: 'item-5',
    itemTitle: 'Old Sendgrid Key',
    status: 'approved',
    firstDetectedAt: '2026-08-10T00:00:00.000Z',
    lastSeenAt: '2026-08-15T00:00:00.000Z',
    warnings: { notFound: true, tagMissing: false },
  },
  {
    id: 'target-dismissed-1',
    vaultId: 'vault-1',
    vaultName: 'Infra',
    itemId: 'item-6',
    itemTitle: '社内 Wiki パスワード',
    status: 'dismissed',
    firstDetectedAt: '2026-08-12T00:00:00.000Z',
    lastSeenAt: '2026-08-22T00:00:00.000Z',
    warnings: { notFound: false, tagMissing: false },
  },
]

function mockFetch(syncTargets: OnePasswordSyncTarget[]) {
  return () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/onepassword/sync-targets') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ syncTargets }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ updated: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return () => {
      globalThis.fetch = originalFetch
    }
  }
}

const meta = {
  title: 'Dashboard/Integrations/OnePasswordSyncTargetsDialog',
  component: OnePasswordSyncTargetsDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    integrationId: 'int_test001',
    currentSyncTag: 'seiton',
    currentAccountUrl: 'https://my.1password.com',
    onClose: () => {},
    onSaved: () => {},
  },
  beforeEach: mockFetch(targets),
} satisfies Meta<typeof OnePasswordSyncTargetsDialog>

export default meta
type Story = StoryObj<typeof meta>

/** 同期候補・同期中（タグ外れ / 未検出の警告あり）・却下済みが揃った状態 */
export const Default: Story = {}

/** 接続直後（候補も同期中もない）。タグ付けとスキャンの案内を表示する */
export const Empty: Story = {
  beforeEach: mockFetch([]),
}

/** 同期候補のみが検出された状態（承認前） */
export const PendingOnly: Story = {
  beforeEach: mockFetch(targets.filter((t) => t.status === 'pending')),
}
