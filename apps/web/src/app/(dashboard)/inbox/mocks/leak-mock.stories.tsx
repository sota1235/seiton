import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LeakedCredentialScreen, LeakTaskScreen, UnregisteredLeakScreen } from './leak-mock'

/** 漏洩したキーの画面モック。未実装で、データは架空（docs/specs/spec-leak-matching.md） */
const meta: Meta = {
  title: 'Mock/漏洩したキー',
  parameters: { layout: 'fullscreen', nextjs: { appDirectory: true } },
}

export default meta
type Story = StoryObj

export const TaskList: Story = { name: 'Task: 漏洩', render: () => <LeakTaskScreen /> }

export const TaskListAll: Story = { name: 'Task: すべて', render: () => <LeakTaskScreen initialTab="all" /> }

export const TaskListNotConnected: Story = {
  name: 'Task: AWS を未接続',
  render: () => <LeakTaskScreen awsConnected={false} />,
}

export const Credential: Story = { name: '台帳にあるキー', render: () => <LeakedCredentialScreen /> }

export const Unregistered: Story = { name: '台帳にないキー', render: () => <UnregisteredLeakScreen /> }

export const Dismiss: Story = {
  name: '対応不要にする',
  render: () => <UnregisteredLeakScreen initialDismissing />,
}
