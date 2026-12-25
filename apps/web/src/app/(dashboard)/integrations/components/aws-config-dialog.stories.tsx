import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AWSConfigDialog } from './aws-config-dialog'

const meta = {
  title: 'Dashboard/Integrations/AWSConfigDialog',
  component: AWSConfigDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    integrationId: 'int_test001',
    currentRoleArn: 'arn:aws:iam::123456789012:role/seiton-scanner-readonly',
    currentRegion: 'ap-northeast-1',
    externalId: 'seiton-tz4a98xxat96iws9zmbrgj3a',
    onClose: () => {},
    onSaved: () => {},
  },
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ integration: { id: 'int_test001' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    return () => {
      globalThis.fetch = originalFetch
    }
  },
} satisfies Meta<typeof AWSConfigDialog>

export default meta
type Story = StoryObj<typeof meta>

/** ロール ARN / リージョンはどちらも非秘密のため、現在の値を初期表示する */
export const Default: Story = {}

/** 接続直後などで config が未設定の場合は空欄で開く */
export const Empty: Story = {
  args: {
    currentRoleArn: null,
    currentRegion: null,
  },
}

/** PATCH が失敗した場合はダイアログ内にエラーを表示し、閉じない */
export const SaveFailed: Story = {
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          error:
            'AWS の接続設定が不正です。IAM ロール ARN（arn:aws:iam::<アカウントID>:role/<ロール名>）とリージョン（例: ap-northeast-1）を入力してください。',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      )
    return () => {
      globalThis.fetch = originalFetch
    }
  },
}
