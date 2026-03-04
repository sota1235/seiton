import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { TeamCombobox } from './team-combobox'

const sampleTeams = [
  { id: 'team-1', name: 'Platform' },
  { id: 'team-2', name: 'Security' },
  { id: 'team-3', name: 'Backend' },
  { id: 'team-4', name: 'Frontend' },
  { id: 'team-5', name: 'Infrastructure' },
]

const meta = {
  title: 'Dashboard/Inventory/TeamCombobox',
  component: TeamCombobox,
  tags: ['autodocs'],
  args: {
    teams: sampleTeams,
    selectedTeamId: '',
    onSelect: fn(),
  },
  decorators: [
    (Story) => (
      <div className="max-w-xs">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TeamCombobox>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithSelection: Story = {
  args: {
    selectedTeamId: 'team-2',
  },
}

export const WithError: Story = {
  args: {
    teams: [],
    error: 'チーム一覧の取得に失敗しました',
  },
}

export const NoTeams: Story = {
  args: {
    teams: [],
  },
}
