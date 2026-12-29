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
    integrationType: 'github',
    onConfirm: () => {},
  },
}

/** Issue 用の接続には、スキャンで検出したデータの選択肢がない */
export const IssueIntegration: Story = {
  args: { ...Open.args, integrationName: 'GitHub Issues', integrationType: 'github_issues' },
}

/** キーレスの Claude には失効するキーがないため、ルールのアーカイブを案内する */
export const AnthropicKeyless: Story = {
  args: { ...Open.args, integrationName: 'Claude', integrationType: 'anthropic', isAnthropicKeyless: true },
}
