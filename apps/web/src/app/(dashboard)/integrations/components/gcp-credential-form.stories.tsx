import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { GCPCredentialForm, GCPKeylessSetupGuide } from './credential-forms'

const TENANT_EMAIL = 'tenant-p0jyio79i0qly0mx28lepbw@seiton-agents-staging.iam.gserviceaccount.com'

/**
 * テナント SA 発行 API（POST /api/integrations/gcp/tenant-service-account）をモックする。
 * 実際の GCP を呼ばずにキーレス方式の表示を確認できるようにする
 */
function mockProvisioning(response: { status: number; body: unknown }) {
  return () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/integrations/gcp/tenant-service-account')) {
        return new Response(JSON.stringify(response.body), {
          status: response.status,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    return () => {
      globalThis.fetch = originalFetch
    }
  }
}

const meta = {
  title: 'Dashboard/Integrations/GCPCredentialForm',
  component: GCPCredentialForm,
  tags: ['autodocs'],
  args: {
    onSubmit: () => {},
    isSaving: false,
    error: null,
    submitLabel: '作成する',
  },
  beforeEach: mockProvisioning({ status: 200, body: { email: TENANT_EMAIL } }),
} satisfies Meta<typeof GCPCredentialForm>

export default meta
type Story = StoryObj<typeof meta>

/**
 * 初期状態。認証方式が未選択で、スキャン範囲もまだ出ない。
 * 「キーレス（推奨）」を選ぶとテナント SA が発行されメールアドレスが表示される
 */
export const Default: Story = {}

/** 発行 API が失敗した場合（権限不足・エージェントプロジェクト未設定など） */
export const ProvisioningFailed: Story = {
  beforeEach: mockProvisioning({
    status: 502,
    body: { error: 'テナント用サービスアカウントの発行に失敗しました' },
  }),
}

/** キーレス連携が構成されていない環境（キー方式のみで接続する） */
export const KeylessUnavailable: Story = {
  beforeEach: mockProvisioning({
    status: 503,
    body: {
      error: 'この環境ではキーレス連携を利用できません。サービスアカウントキー方式で接続してください。',
    },
  }),
}

/** 保存中（送信ボタンが無効になる） */
export const Saving: Story = {
  args: { isSaving: true },
}

/** サーバ側の検証エラーを表示している状態 */
export const WithError: Story = {
  args: { error: 'テナント用サービスアカウントが発行されていません。接続ダイアログを開き直してください。' },
}

/**
 * 作成直後のセットアップ手順（フォームが成功後に切り替えて表示する画面）。
 * 単体でも Storybook で確認できるよう別コンポーネントとして export している
 */
export const SetupGuideProject: StoryObj<typeof GCPKeylessSetupGuide> = {
  name: 'SetupGuide（プロジェクト範囲）',
  render: () => (
    <GCPKeylessSetupGuide
      tenantEmail={TENANT_EMAIL}
      scope="project"
      scopeId="my-project-id"
      onClose={() => {}}
    />
  ),
}

export const SetupGuideOrganization: StoryObj<typeof GCPKeylessSetupGuide> = {
  name: 'SetupGuide（組織範囲・roles/browser を含む）',
  render: () => (
    <GCPKeylessSetupGuide
      tenantEmail={TENANT_EMAIL}
      scope="organization"
      scopeId="123456789012"
      onClose={() => {}}
    />
  ),
}
