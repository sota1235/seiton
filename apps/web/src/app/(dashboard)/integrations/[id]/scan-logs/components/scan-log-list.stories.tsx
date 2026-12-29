import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ScanLogList, type ScanLogListItem } from './scan-log-list'

const detailResponse = {
  entries: [
    { sequence: 1, level: 'info', message: 'GitHub インテグレーション「GitHub (my-org)」をスキャンします（org: my-org）', context: null },
    { sequence: 2, level: 'warn', message: 'プロジェクト legacy-project の Secret Manager 取得に失敗しました（このプロジェクトの既存 Location は削除判定から除外）: PERMISSION_DENIED', context: { projectId: 'legacy-project' } },
    { sequence: 3, level: 'info', message: 'Secret 12 件・Deploy Key 3 件を検出しました', context: null },
  ],
}

const listResponse = { items: [], nextCursor: null }

const meta = {
  title: 'Dashboard/Integrations/ScanLogs/ScanLogList',
  component: ScanLogList,
  tags: ['autodocs'],
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input) => {
      const url = String(input)
      // 「さらに表示する」は一覧 API、行の展開は詳細 API を呼ぶ
      const body = url.includes('cursor=') ? listResponse : detailResponse
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return () => {
      globalThis.fetch = originalFetch
    }
  },
} satisfies Meta<typeof ScanLogList>

export default meta
type Story = StoryObj<typeof meta>

const baseItem: ScanLogListItem = {
  id: 'log-1',
  status: 'success',
  trigger: 'manual',
  triggeredByName: '山田 太郎',
  locationsFound: 42,
  locationsNew: 3,
  locationsUpdated: 39,
  locationsDeleted: 0,
  summary: [
    { resource: 'gcp_secrets', found: 42, created: 3, updated: 39, deleted: 0 },
    { resource: 'gcp_service_account_keys', found: 5, credentialsCreated: 2 },
    { resource: 'gcp_api_keys', found: 3, credentialsCreated: 0 },
  ],
  errorMessage: null,
  startedAt: '2026-08-22T10:00:00Z',
  finishedAt: '2026-08-22T10:01:23Z',
}

export const Default: Story = {
  args: {
    integrationId: 'int-1',
    initialItems: [
      { ...baseItem, id: 'log-4', status: 'running', startedAt: new Date().toISOString(), finishedAt: null },
      { ...baseItem, id: 'log-3', status: 'failed', locationsFound: 0, locationsUpdated: 0, summary: null, errorMessage: 'GitHub App の認証に失敗しました。インテグレーションの認証情報を設定し直してください。', startedAt: '2026-08-22T09:00:00Z', finishedAt: '2026-08-22T09:00:05Z' },
      { ...baseItem, id: 'log-2', status: 'partial', trigger: 'scheduled', triggeredByName: null, startedAt: '2026-08-22T08:00:00Z', finishedAt: '2026-08-22T08:02:10Z' },
      { ...baseItem, id: 'log-1', startedAt: '2026-08-21T10:00:00Z', finishedAt: '2026-08-21T10:00:45Z' },
    ],
    initialNextCursor: null,
  },
}

export const WithPagination: Story = {
  args: {
    ...Default.args,
    initialNextCursor: 'dummy-cursor',
  },
}

export const Empty: Story = {
  args: {
    integrationId: 'int-1',
    initialItems: [],
    initialNextCursor: null,
  },
}
