import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { RenameIntegrationDialog } from './rename-integration-dialog'

const meta = {
  title: 'Dashboard/Integrations/RenameIntegrationDialog',
  component: RenameIntegrationDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    integrationId: 'int_test001',
    currentDisplayName: 'GitHub (my-org)',
    onClose: () => {},
    onRenamed: () => {},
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
} satisfies Meta<typeof RenameIntegrationDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const LongName: Story = {
  args: {
    currentDisplayName: 'Google Cloud (production / shared-vpc-host-project)',
  },
}

/** PATCH が失敗した場合はダイアログ内にエラーを表示する */
export const SaveFailed: Story = {
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: '表示名は 1〜200 文字で入力してください' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    return () => {
      globalThis.fetch = originalFetch
    }
  },
}
