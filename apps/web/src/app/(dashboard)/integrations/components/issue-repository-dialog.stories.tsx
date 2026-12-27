import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { IssueRepositoryDialog } from './issue-repository-dialog'

const meta = {
  title: 'Dashboard/Integrations/IssueRepositoryDialog',
  component: IssueRepositoryDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    integrationId: 'int_test001',
    currentRepository: 'my-org/security-tasks',
    onClose: () => {},
    onSaved: () => {},
  },
} satisfies Meta<typeof IssueRepositoryDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
