import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { IntegrationIcon } from '@/components/icons'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'

const meta = {
  title: 'Components/Icons/IntegrationIcon',
  component: IntegrationIcon,
  tags: ['autodocs'],
  args: { type: 'github' },
} satisfies Meta<typeof IntegrationIcon>

export default meta
type Story = StoryObj<typeof meta>

export const GitHub: Story = {
  args: { className: 'w-6 h-6' },
}

/** グレーアウト表示。切断済みインテグレーションなど非アクティブ状態で使用する */
export const Muted: Story = {
  args: { type: 'cloudflare', className: 'w-6 h-6', muted: true },
}

/** 未知のタイプ（カスタムサービス等）は何も描画しない */
export const UnknownType: Story = {
  args: { type: 'unknown-service' },
}

/** 全インテグレーションの一覧（カラー / グレーアウト）。INTEGRATION_TYPE_LABELS から導出する */
export const AllIntegrations: Story = {
  render: () => (
    <div className="space-y-2">
      {Object.entries(INTEGRATION_TYPE_LABELS).map(([type, label]) => (
        <div key={type} className="flex items-center gap-4 text-sm">
          <IntegrationIcon type={type} className="w-6 h-6" />
          <IntegrationIcon type={type} className="w-6 h-6" muted />
          <span>{label}</span>
        </div>
      ))}
    </div>
  ),
}
