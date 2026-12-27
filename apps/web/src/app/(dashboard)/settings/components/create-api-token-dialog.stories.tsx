import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CreateApiTokenDialog, type CreateApiTokenResult } from './create-api-token-dialog'

const meta = {
  title: 'Dashboard/Settings/CreateApiTokenDialog',
  component: CreateApiTokenDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    onClose: () => {},
    onCreate: async (): Promise<CreateApiTokenResult> => ({ ok: true, value: `seiton_pat_${'x'.repeat(43)}` }),
  },
} satisfies Meta<typeof CreateApiTokenDialog>

export default meta
type Story = StoryObj<typeof meta>

/** 発行すると、値を 1 回だけ表示する画面に切り替わる */
export const Default: Story = {}

export const LimitExceeded: Story = {
  args: {
    onCreate: async () => ({
      ok: false,
      error: '有効な API トークンと CLI のログインは、合わせて 1 人 10 個までです。使っていないトークンを失効してください',
    }),
  },
}
