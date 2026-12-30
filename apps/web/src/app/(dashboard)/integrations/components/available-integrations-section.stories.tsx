import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ISSUE_INTEGRATION_TYPE, SCANNABLE_INTEGRATION_TYPES } from '@seiton/shared'
import { AvailableIntegrationsSection } from './available-integrations-section'

const meta = {
  title: 'Dashboard/Integrations/AvailableIntegrationsSection',
  component: AvailableIntegrationsSection,
  tags: ['autodocs'],
  args: { awsExternalId: 'org_test001', types: SCANNABLE_INTEGRATION_TYPES },
} satisfies Meta<typeof AvailableIntegrationsSection>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** 「Issue 連携」のタブ */
export const Issues: Story = { args: { types: [ISSUE_INTEGRATION_TYPE] } }
