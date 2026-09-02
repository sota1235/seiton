import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DeleteIntegrationDialog } from './delete-integration-dialog'

const meta = {
  title: 'Dashboard/Integrations/Detail/DeleteIntegrationDialog',
  component: DeleteIntegrationDialog,
  tags: ['autodocs'],
} satisfies Meta<typeof DeleteIntegrationDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Open: Story = {
  args: {
    open: true,
    onClose: () => {},
    integrationName: 'GitHub (my-org)',
    onConfirm: () => {},
  },
}
