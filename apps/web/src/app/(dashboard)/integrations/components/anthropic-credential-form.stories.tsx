import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AnthropicCredentialForm } from './credential-forms'

/** テナント SA 発行 API をモックし、Google Cloud を呼ばずにキーレスの表示を確かめる */
function mockProvisioning(status: number, body: unknown) {
  return () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    return () => {
      globalThis.fetch = originalFetch
    }
  }
}

const meta = {
  title: 'Dashboard/Integrations/AnthropicCredentialForm',
  component: AnthropicCredentialForm,
  tags: ['autodocs'],
  args: {
    onSubmit: () => {},
    isSaving: false,
    error: null,
    submitLabel: '接続する',
  },
  beforeEach: mockProvisioning(200, {
    email: 'tenant-p0jyio79i0qly0mx28lepbw@seiton-agents-staging.iam.gserviceaccount.com',
    uniqueId: '101308040572104320377',
  }),
} satisfies Meta<typeof AnthropicCredentialForm>

export default meta
type Story = StoryObj<typeof meta>

/** キーレスを有効にしていない環境（既定）。Admin API Key の入力だけを出す */
export const Default: Story = {}

/** キーレスを有効にした環境。「キーレス（推奨）」を選ぶと、ルールに設定する値が表示される */
export const KeylessEnabled: Story = {
  args: { keylessEnabled: true },
}

/** 一意の ID を取得できなかった場合。ルールを作れないため、再試行を案内する */
export const ProvisioningFailed: Story = {
  args: { keylessEnabled: true },
  beforeEach: mockProvisioning(200, { email: 'tenant-abc@example.iam.gserviceaccount.com', uniqueId: null }),
}
