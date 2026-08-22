import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ScanLogStatusBadge } from './scan-log-status-badge'

const meta = {
  title: 'Dashboard/Integrations/ScanLogs/ScanLogStatusBadge',
  component: ScanLogStatusBadge,
  tags: ['autodocs'],
} satisfies Meta<typeof ScanLogStatusBadge>

export default meta
type Story = StoryObj<typeof meta>

export const Success: Story = {
  args: { status: 'success', startedAt: '2026-08-22T10:00:00Z' },
}

export const Partial: Story = {
  args: { status: 'partial', startedAt: '2026-08-22T10:00:00Z' },
}

export const Failed: Story = {
  args: { status: 'failed', startedAt: '2026-08-22T10:00:00Z' },
}

export const Running: Story = {
  args: { status: 'running', startedAt: new Date().toISOString() },
}

export const Interrupted: Story = {
  args: { status: 'interrupted', startedAt: '2026-08-22T10:00:00Z' },
}

/** running のまま 1 時間を超えた行は「中断」として表示される */
export const RunningTimedOut: Story = {
  args: { status: 'running', startedAt: '2026-01-01T00:00:00Z' },
}
