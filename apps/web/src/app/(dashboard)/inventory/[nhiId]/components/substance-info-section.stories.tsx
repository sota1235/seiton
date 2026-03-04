import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { SubstanceInfoSection } from './substance-info-section'
import type { SubstanceInfo } from './substance-info-section'

const meta = {
  title: 'Dashboard/Inventory/Detail/SubstanceInfoSection',
  component: SubstanceInfoSection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SubstanceInfoSection>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const baseSubstance: SubstanceInfo = {
  id: 'sub-1',
  serviceName: 'Deploy Bot',
  keyType: 'pat',
  purpose: 'CI/CD デプロイ用',
  permissions: 'repo, admin:org',
  sensitivityLevel: 'high',
  ownerTeamName: 'Platform',
  ownerTeamId: 'team-1',
  identifierHint: 'abcd',
  lastRotatedAt: new Date(now.getTime() - 45 * 86400000).toISOString(),
  rotationPeriodDays: 90,
  status: 'active',
  enrichedAt: new Date(now.getTime() - 10 * 86400000).toISOString(),
  enrichmentSource: 'web',
}

export const WithSubstance: Story = {
  args: { substance: baseSubstance },
}

export const WithoutSubstance: Story = {
  args: {
    substance: null,
    onEnrichClick: fn(),
  },
}

export const RotationDue: Story = {
  args: {
    substance: {
      ...baseSubstance,
      lastRotatedAt: new Date(now.getTime() - 120 * 86400000).toISOString(),
      rotationPeriodDays: 90,
      createdAt: new Date(now.getTime() - 200 * 86400000).toISOString(),
    },
  },
}

export const RotationDueNeverRotated: Story = {
  args: {
    substance: {
      ...baseSubstance,
      lastRotatedAt: null,
      rotationPeriodDays: 90,
      createdAt: new Date(now.getTime() - 120 * 86400000).toISOString(),
    },
  },
}

export const MinimalSubstance: Story = {
  args: {
    substance: {
      ...baseSubstance,
      purpose: null,
      permissions: null,
      ownerTeamName: null,
      ownerTeamId: null,
      identifierHint: null,
      lastRotatedAt: null,
      rotationPeriodDays: null,
      enrichedAt: null,
      enrichmentSource: null,
    },
  },
}
