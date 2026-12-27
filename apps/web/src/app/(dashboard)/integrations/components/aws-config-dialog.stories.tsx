import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AWS_CONFIG_ERROR } from '@/lib/integration-schemas'
import { AWSConfigDialog } from './aws-config-dialog'

const meta = {
  title: 'Dashboard/Integrations/AWSConfigDialog',
  component: AWSConfigDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    integrationId: 'int_test001',
    currentRoleArn: 'arn:aws:iam::123456789012:role/seiton-scanner-readonly',
    currentRegions: ['ap-northeast-1', 'us-east-1'],
    externalId: 'org_test001',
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

/** 有効なリージョンをスキャンのたびに調べる設定 */
export const AllRegions: Story = {
  args: { currentRegions: 'all' },
}

/** 接続直後などで config が未設定の場合は空欄で開く */
export const Empty: Story = {
  args: {
    currentRoleArn: null,
    currentRegions: [],
  },
}

/** PATCH が失敗した場合はダイアログ内にエラーを表示し、閉じない */
export const SaveFailed: Story = {
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          error: AWS_CONFIG_ERROR,
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      )
    return () => {
      globalThis.fetch = originalFetch
    }
  },
}
