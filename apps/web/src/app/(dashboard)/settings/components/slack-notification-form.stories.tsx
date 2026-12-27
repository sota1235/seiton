import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { SlackNotificationForm, type SlackNotificationFormProps } from './slack-notification-form'

const onSave: SlackNotificationFormProps['onSave'] = async () => null

const meta = {
  title: 'Dashboard/Settings/SlackNotificationForm',
  component: SlackNotificationForm,
  tags: ['autodocs'],
  args: { channelId: 'C0123456789', canManage: true, onSave },
} satisfies Meta<typeof SlackNotificationForm>

export default meta
type Story = StoryObj<typeof meta>

export const Configured: Story = {}
export const NotConfigured: Story = { args: { channelId: null } }
export const SaveFailed: Story = {
  args: { onSave: async () => 'Slack 通知の設定を保存できませんでした。' },
}
export const ReadOnly: Story = { args: { canManage: false } }
