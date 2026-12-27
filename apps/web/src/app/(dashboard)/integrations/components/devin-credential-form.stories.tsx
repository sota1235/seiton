import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DevinCredentialForm } from './credential-forms'

const meta = {
  title: 'Dashboard/Integrations/DevinCredentialForm',
  component: DevinCredentialForm,
  tags: ['autodocs'],
  args: {
    onSubmit: () => {},
    isSaving: false,
    error: null,
    submitLabel: '接続する',
  },
} satisfies Meta<typeof DevinCredentialForm>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithError: Story = {
  args: { error: 'API キーの形式が正しくありません。Devin で発行した「cog_」で始まるキーをそのまま貼り付けてください' },
}
