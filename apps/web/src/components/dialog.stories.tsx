import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { Dialog } from './dialog'

const meta = {
  title: 'Components/Dialog',
  component: Dialog,
  tags: ['autodocs'],
  args: {
    open: true,
    onClose: fn(),
    title: 'ダイアログの見出し',
    children: (
      <div className="p-5 space-y-4">
        <p className="text-sm text-gray-700">
          ヘッダーより下は children としてそのまま描画される。
        </p>
        <div className="flex items-center gap-2 justify-end">
          <button className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600">
            キャンセル
          </button>
          <button className="text-sm px-4 py-2 rounded bg-gray-900 text-white">実行する</button>
        </div>
      </div>
    ),
  },
  decorators: [
    (Story) => (
      <div className="relative min-h-[300px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Dialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** title を省略するとヘッダーごと描画されない（確認ダイアログ等で使う） */
export const WithoutHeader: Story = {
  args: {
    title: undefined,
    children: (
      <div className="p-6 space-y-4">
        <h3 className="text-lg font-semibold text-gray-900">削除しますか？</h3>
        <p className="text-sm text-gray-600">この操作は取り消せません。</p>
      </div>
    ),
  },
}

export const Wide: Story = {
  args: {
    className: 'max-w-2xl',
  },
}

export const Closed: Story = {
  args: {
    open: false,
  },
}
