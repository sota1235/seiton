import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { IssueLabelsDialog } from './issue-labels-dialog'

const meta = {
  title: 'Components/IssueLabelsDialog',
  component: IssueLabelsDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    title: 'GitHub Issues のラベルを変更',
    label: 'ラベル',
    integrationType: 'github_issues',
    onSave: async () => Response.json({}),
    currentLabels: ['security', 'team:platform'],
    children: '空にすると、既定のラベルを付けます。',
    onClose: () => {},
    onSaved: () => {},
  },
} satisfies Meta<typeof IssueLabelsDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Empty: Story = { args: { currentLabels: [] } }
