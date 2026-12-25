import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AvailableIntegrationsSection } from './available-integrations-section'

const meta = {
  title: 'Dashboard/Integrations/AvailableIntegrationsSection',
  component: AvailableIntegrationsSection,
  tags: ['autodocs'],
  args: {
    awsExternalId: 'seiton-tz4a98xxat96iws9zmbrgj3a',
  },
} satisfies Meta<typeof AvailableIntegrationsSection>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
