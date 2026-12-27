import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { SlackChannelCombobox } from './slack-channel-combobox'

const meta = {
  title: 'Components/SlackChannelCombobox',
  component: SlackChannelCombobox,
  tags: ['autodocs'],
  args: {
    id: 'channel',
    value: '',
    noneLabel: '通知しない',
    onSelect: fn(),
    channels: [
      { id: 'C1', name: 'general', isPrivate: false, isMember: false },
      { id: 'C2', name: 'security-alerts', isPrivate: false, isMember: true },
      { id: 'C3', name: 'security-team', isPrivate: true, isMember: true },
    ],
  },
} satisfies Meta<typeof SlackChannelCombobox>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const Selected: Story = { args: { value: 'C3' } }
export const Many: Story = {
  args: {
    channels: Array.from({ length: 3000 }, (_, i) => ({
      id: `C${i}`,
      name: `channel-${i}`,
      isPrivate: false,
      isMember: false,
    })),
  },
}
