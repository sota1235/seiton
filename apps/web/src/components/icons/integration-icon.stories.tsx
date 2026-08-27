import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import type { IntegrationType } from '@seiton/shared'
import { IntegrationIcon } from '@/components/icons'

const ALL_TYPES: { type: IntegrationType; label: string }[] = [
  { type: 'github', label: 'GitHub' },
  { type: 'gcp', label: 'Google Cloud' },
  { type: 'aws', label: 'AWS' },
  { type: 'cloudflare', label: 'Cloudflare' },
  { type: 'onepassword', label: '1Password' },
]

const meta = {
  title: 'Components/Icons/IntegrationIcon',
  component: IntegrationIcon,
  tags: ['autodocs'],
} satisfies Meta<typeof IntegrationIcon>

export default meta
type Story = StoryObj<typeof meta>

export const GitHub: Story = {
  args: { type: 'github', className: 'w-6 h-6' },
}

/** グレーアウト表示。切断済みインテグレーションなど非アクティブ状態で使用する */
export const Muted: Story = {
  args: { type: 'cloudflare', className: 'w-6 h-6', muted: true },
}

/** 未知のタイプ（カスタムサービス等）は何も描画しない */
export const UnknownType: Story = {
  args: { type: 'unknown-service' },
}

/** 全インテグレーションの一覧（カラー / グレーアウト） */
export const AllIntegrations: Story = {
  args: { type: 'github' },
  render: () => (
    <div className="space-y-2">
      {ALL_TYPES.map(({ type, label }) => (
        <div key={type} className="flex items-center gap-4 text-sm">
          <IntegrationIcon type={type} className="w-6 h-6" />
          <IntegrationIcon type={type} className="w-6 h-6" muted />
          <span>{label}</span>
        </div>
      ))}
    </div>
  ),
}
