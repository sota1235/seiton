import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { PlannedActionDialog } from './planned-action-dialog'

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/PlannedActionDialog',
  component: PlannedActionDialog,
  tags: ['autodocs'],
  args: {
    onSubmit: fn(),
    onCancel: fn(),
  },
} satisfies Meta<typeof PlannedActionDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Declare: Story = {
  args: {
    open: true,
    serviceName: 'Google Cloud',
    keyTypeName: 'Service Account Key',
    revocationGuide: {
      url: 'https://cloud.google.com/iam/docs/keys-create-delete',
      text: 'Google Cloud コンソールの IAM と管理 → サービスアカウント → 対象アカウントの「キー」タブから該当キーを削除する。',
    },
    mode: 'declare',
    initialNote: '',
    isSubmitting: false,
  },
}

export const DeclareWithoutGuide: Story = {
  args: {
    ...Declare.args,
    keyTypeName: 'カスタムキー',
    revocationGuide: null,
  },
}

export const EditNote: Story = {
  args: {
    ...Declare.args,
    mode: 'edit',
    initialNote: 'Workload Identity 移行が完了したら失効させる（担当: platform チーム）',
  },
}

export const Submitting: Story = {
  args: {
    ...Declare.args,
    isSubmitting: true,
  },
}
