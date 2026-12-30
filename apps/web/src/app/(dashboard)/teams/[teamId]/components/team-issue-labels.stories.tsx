import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { TeamIssueLabels } from './team-issue-labels'

const meta = {
  title: 'Dashboard/Teams/TeamIssueLabels',
  component: TeamIssueLabels,
  tags: ['autodocs'],
  args: {
    items: [{ integrationType: 'github_issues', destination: { name: 'my-org/security-tasks', url: 'https://github.com/my-org/security-tasks' }, labels: ['security', 'team:platform'] }],
    canManage: true,
    onSave: async () => Response.json({}),
    onSaved: () => {},
  },
} satisfies Meta<typeof TeamIssueLabels>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Empty: Story = { args: { items: [{ integrationType: 'github_issues', destination: null, labels: [] }] } }

export const ReadOnly: Story = { args: { canManage: false } }
