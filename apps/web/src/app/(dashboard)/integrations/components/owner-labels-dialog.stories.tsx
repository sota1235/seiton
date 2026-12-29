import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { OwnerLabelsDialog } from './owner-labels-dialog'

const meta = {
  title: 'Dashboard/Integrations/OwnerLabelsDialog',
  component: OwnerLabelsDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    integrationId: 'int_test001',
    integrationType: 'gcp',
    currentKeys: { team: 'seiton-team', admin: 'seiton-owner' },
    onClose: () => {},
    onSaved: () => {},
  },
} satisfies Meta<typeof OwnerLabelsDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** 自動で設定していない接続。既定のキーを入れておく。AWS と 1Password ではタグを読み取る */
export const NotConfigured: Story = {
  args: { integrationType: 'aws', currentKeys: { team: null, admin: null } },
}
