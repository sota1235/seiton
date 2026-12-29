import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DashboardShell } from './dashboard-shell'

const meta = {
  title: 'Dashboard/DashboardShell',
  component: DashboardShell,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    nextjs: {
      appDirectory: true,
      navigation: {
        pathname: '/notes',
      },
    },
  },
} satisfies Meta<typeof DashboardShell>

export default meta
type Story = StoryObj<typeof meta>

export const Desktop: Story = {
  args: {
    email: 'taro@example.com',
    signOutAction: async () => {},
    children: (
      <div className="p-8">
        <h2 className="text-2xl font-bold">コンテンツ</h2>
        <p className="text-sm text-muted-foreground mt-1">
          メインコンテンツがここに表示されます。
        </p>
      </div>
    ),
  },
}

export const Mobile: Story = {
  args: Desktop.args,
  parameters: {
    viewport: { defaultViewport: 'mobile1' },
  },
}

/** 公開デモ。デモであることを伝える帯を出し、サインアウトは出さない */
export const Demo: Story = {
  args: { ...Desktop.args, email: 'demo@example.com', isDemo: true },
}
