import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { UnlinkIssueDialog } from './unlink-issue-dialog'

const meta = {
  title: 'Dashboard/Inbox/UnlinkIssueDialog',
  component: UnlinkIssueDialog,
  tags: ['autodocs'],
  args: {
    target: {
      link: {
        id: 'link-1',
        subjectType: 'credential',
        subjectId: 'cred-1',
        number: '12',
        url: 'https://github.com/my-org/security-tasks/issues/12',
        status: 'open',
        assignee: null,
      },
      title: '本番デプロイ用トークン',
    },
    onClose: () => {},
    onUnlinked: () => {},
  },
} satisfies Meta<typeof UnlinkIssueDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Open: Story = {}
