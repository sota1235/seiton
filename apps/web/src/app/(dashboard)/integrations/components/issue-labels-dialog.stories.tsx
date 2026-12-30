import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { IssueLabelsDialog } from './issue-labels-dialog'

const meta = {
  title: 'Dashboard/Integrations/IssueLabelsDialog',
  component: IssueLabelsDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    integrationId: 'int_test001',
    currentRules: [
      { team: { id: 'team_1', name: 'Platform' }, labels: ['security', 'team:platform'] },
      { team: { id: 'team_2', name: 'データ基盤' }, labels: ['security', 'team:data'] },
      { team: null, labels: ['security', 'needs-triage'] },
    ],
    onClose: () => {},
    onSaved: () => {},
  },
} satisfies Meta<typeof IssueLabelsDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Empty: Story = { args: { currentRules: [] } }
