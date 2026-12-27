import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { SlackNotificationForm, type SlackNotificationFormProps } from './slack-notification-form'

const onSave: SlackNotificationFormProps['onSave'] = async () => null
const choices: SlackNotificationFormProps['choices'] = {
  channels: [
    { id: 'C0123456789', name: 'security-alerts', isPrivate: false, isExternal: false, isMember: true },
    { id: 'C0123456780', name: 'security-team', isPrivate: true, isExternal: false, isMember: true },
    { id: 'C0123456781', name: 'general', isPrivate: false, isExternal: false, isMember: false },
  ],
  truncated: false,
}

const meta = {
  title: 'Dashboard/Settings/SlackNotificationForm',
  component: SlackNotificationForm,
  tags: ['autodocs'],
  args: { channelId: 'C0123456789', choices, reloading: false, onReload: () => {}, onSave },
} satisfies Meta<typeof SlackNotificationForm>

export default meta
type Story = StoryObj<typeof meta>

export const Configured: Story = {}
export const NotConfigured: Story = { args: { channelId: null } }
export const NotJoined: Story = { args: { channelId: 'C0123456781' } }
export const NotFound: Story = { args: { channelId: 'C9999999999' } }
export const ManualInput: Story = {
  args: { choices: { unavailableReason: 'この環境には Slack のトークンが設定されていません。' } },
}
export const SaveFailed: Story = {
  args: { onSave: async () => 'Slack 通知の設定を保存できませんでした。' },
}
