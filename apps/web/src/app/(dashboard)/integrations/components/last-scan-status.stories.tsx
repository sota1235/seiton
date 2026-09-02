import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LastScanStatus } from './last-scan-status'

const meta = {
  title: 'Dashboard/Integrations/LastScanStatus',
  component: LastScanStatus,
  tags: ['autodocs'],
  args: {
    integrationId: 'int_test001',
    lastScannedAt: '2026-09-02T04:08:00Z',
    canViewScanLogs: true,
  },
} satisfies Meta<typeof LastScanStatus>

export default meta
type Story = StoryObj<typeof meta>

/** 履歴なし: lastScannedAt だけを出す */
export const NoScanLog: Story = {
  args: { latestScanLog: null },
}

export const NeverScanned: Story = {
  args: { lastScannedAt: null, latestScanLog: null },
}

export const Succeeded: Story = {
  args: { latestScanLog: { status: 'success', startedAt: '2026-09-02T04:08:00Z' } },
}

/** 一部失敗: admin にはスキャン履歴へのリンクになる */
export const Partial: Story = {
  args: { latestScanLog: { status: 'partial', startedAt: '2026-09-02T04:08:00Z' } },
}

/** 失敗: 最終スキャン（鮮度）を残したまま最新の実行を赤字リンクで併記する */
export const Failed: Story = {
  args: {
    lastScannedAt: '2026-08-30T02:00:00Z',
    latestScanLog: { status: 'failed', startedAt: '2026-09-02T02:00:00Z' },
  },
}

/** member: 失敗でもリンクにならない */
export const FailedMemberView: Story = {
  args: {
    ...Failed.args,
    canViewScanLogs: false,
  },
}

export const Running: Story = {
  args: {
    lastScannedAt: '2026-09-01T02:00:00Z',
    latestScanLog: { status: 'running', startedAt: new Date().toISOString() },
  },
}
