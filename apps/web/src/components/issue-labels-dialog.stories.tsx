import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { IssueLabelsDialog } from './issue-labels-dialog'

const meta = {
  title: 'Components/IssueLabelsDialog',
  component: IssueLabelsDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    title: 'Issue のラベルを変更',
    label: 'Issue のラベル',
    saveUrl: '/api/teams/team_1/issue-labels',
    currentLabels: ['security', 'team:platform'],
    children: 'このチームが管理する Credential / Location から作成する Issue に付けます。',
    onClose: () => {},
    onSaved: () => {},
  },
} satisfies Meta<typeof IssueLabelsDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Empty: Story = { args: { currentLabels: [] } }
