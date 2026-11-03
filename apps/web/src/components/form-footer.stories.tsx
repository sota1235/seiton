import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { FormFooter } from './form-footer'

const meta = {
  title: 'Components/FormFooter',
  component: FormFooter,
  tags: ['autodocs'],
  args: {
    onCancel: fn(),
    onSubmit: fn(),
    submitLabel: '作成する',
    busyLabel: '作成中...',
    isSubmitting: false,
  },
  decorators: [
    (Story) => (
      <div className="max-w-md p-5 border rounded-lg">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FormFooter>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Submitting: Story = {
  args: { isSubmitting: true },
}

/** 必須項目の未入力など、呼び出し側の条件で送信を無効化する */
export const Disabled: Story = {
  args: { disabled: true },
}

/** 破壊的操作（アーカイブ・解除）。確認ダイアログでは実行中にキャンセルも無効化する */
export const Danger: Story = {
  args: {
    variant: 'danger',
    submitLabel: 'アーカイブする',
    busyLabel: 'アーカイブ中...',
    isSubmitting: true,
    cancelDisabled: true,
  },
}

export const Warning: Story = {
  args: { variant: 'warning', submitLabel: '廃止予定にする', busyLabel: '保存中...' },
}
