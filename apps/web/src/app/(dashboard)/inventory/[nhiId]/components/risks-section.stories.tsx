import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { RisksSection } from './risks-section'
import type { RiskItem } from './risks-section'

const meta = {
  title: 'Dashboard/Inventory/Detail/RisksSection',
  component: RisksSection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof RisksSection>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const sampleRisks: RiskItem[] = [
  {
    id: 'risk-1',
    severity: 'high',
    status: 'open',
    policyName: '過剰権限（Excessive Permissions）',
    detectedAt: new Date(now.getTime() - 5 * 86400000).toISOString(),
    resolvedAt: null,
  },
  {
    id: 'risk-2',
    severity: 'medium',
    status: 'resolved',
    policyName: 'ローテーション期限超過',
    detectedAt: new Date(now.getTime() - 30 * 86400000).toISOString(),
    resolvedAt: new Date(now.getTime() - 2 * 86400000).toISOString(),
  },
  {
    id: 'risk-3',
    severity: 'critical',
    status: 'open',
    policyName: 'ハードコードされたシークレット',
    detectedAt: new Date(now.getTime() - 1 * 86400000).toISOString(),
    resolvedAt: null,
  },
]

export const WithRisks: Story = {
  args: { risks: sampleRisks },
}

export const NoRisks: Story = {
  args: { risks: [] },
}

export const SingleRisk: Story = {
  args: { risks: sampleRisks.slice(0, 1) },
}
