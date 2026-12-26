import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { ConfirmDialog } from './confirm-dialog'

const meta = {
  title: 'Components/ConfirmDialog',
  component: ConfirmDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    title: 'Credential をアーカイブしますか？',
    confirmLabel: 'アーカイブする',
    busyLabel: 'アーカイブ中...',
    isBusy: false,
    onConfirm: fn(),
    onCancel: fn(),
    children: (
      <>
        <p className="text-sm text-gray-600 mb-1">
          <span className="font-medium">GitHub</span> をアーカイブします。
        </p>
        <p className="text-sm text-gray-500 mb-6">
          アーカイブすると一覧のデフォルト表示から外れます。あとから復元できます。
        </p>
      </>
    ),
  },
  decorators: [
    (Story) => (
      <div className="relative min-h-[300px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ConfirmDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Busy: Story = {
  args: { isBusy: true },
}

/** 実行に失敗した理由をボタンの上に表示する */
export const WithError: Story = {
  args: { error: '発行元でまだ有効なためアーカイブできません' },
}

/** 破壊的でない確認は primary の黒ボタンにする */
export const Primary: Story = {
  args: {
    title: '廃止予定を取り消しますか？',
    confirmLabel: '廃止予定を取り消す',
    busyLabel: '取り消し中...',
    variant: 'primary',
    children: <p className="text-sm text-gray-500 mb-4">稼働中の扱いに戻り、督促タスクからも消えます。</p>,
  },
}
