import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { TeamSlackChannels, type TeamSlackChannelsProps } from './team-slack-channels'

const succeed: TeamSlackChannelsProps['onAdd'] = async () => null

const meta = {
  title: 'Dashboard/Teams/TeamSlackChannels',
  component: TeamSlackChannels,
  tags: ['autodocs'],
  args: {
    channelIds: ['C0123456789', 'C0123456780'],
    canManage: true,
    canEnterId: false,
    choices: {
      channels: [
        { id: 'C0123456789', name: 'platform-alerts', isPrivate: false, isExternal: false, isMember: true },
        { id: 'C0123456780', name: 'platform-team', isPrivate: true, isExternal: false, isMember: true },
        { id: 'C0123456781', name: 'general', isPrivate: false, isExternal: false, isMember: false },
      ],
      truncated: false,
    },
    reloading: false,
    onReload: () => {},
    onAdd: succeed,
    onRemove: succeed,
  },
} satisfies Meta<typeof TeamSlackChannels>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const Empty: Story = { args: { channelIds: [] } }
export const ExternallyShared: Story = {
  args: {
    channelIds: ['C0123456789'],
    choices: {
      channels: [{ id: 'C0123456789', name: 'partner', isPrivate: false, isExternal: true, isMember: true }],
      truncated: false,
    },
  },
}
export const ReadOnly: Story = { args: { canManage: false, choices: null } }
export const UnavailableForMember: Story = {
  args: { choices: { unavailableReason: 'この環境には Slack のトークンが設定されていません。' } },
}
export const UnavailableForAdmin: Story = {
  args: { canEnterId: true, choices: { unavailableReason: 'この環境には Slack のトークンが設定されていません。' } },
}
