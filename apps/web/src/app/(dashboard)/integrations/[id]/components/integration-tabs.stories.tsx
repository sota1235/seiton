import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { IntegrationTabs } from './integration-tabs'

const meta = {
  title: 'Dashboard/Integrations/Detail/IntegrationTabs',
  component: IntegrationTabs,
  tags: ['autodocs'],
  args: { integrationId: 'int_test001', canViewScanLogs: true, canViewHistory: true },
} satisfies Meta<typeof IntegrationTabs>

export default meta
type Story = StoryObj<typeof meta>

/** 概要タブ（layout 直下のセグメントなし） */
export const Overview: Story = {
  parameters: { nextjs: { navigation: { segments: [] } } },
}

/** スキャン履歴タブ */
export const ScanLogs: Story = {
  parameters: { nextjs: { navigation: { segments: [['scan-logs', 'scan-logs']] } } },
}

/** 変更履歴タブ。スキャンしない接続（GitHub Issues）にはスキャン履歴がない */
export const History: Story = {
  args: { canViewScanLogs: false },
  parameters: { nextjs: { navigation: { segments: [['history', 'history']] } } },
}

/** member: 履歴の閲覧権限がないためタブは概要だけ */
export const MemberView: Story = {
  args: { canViewScanLogs: false, canViewHistory: false },
  parameters: { nextjs: { navigation: { segments: [] } } },
}
