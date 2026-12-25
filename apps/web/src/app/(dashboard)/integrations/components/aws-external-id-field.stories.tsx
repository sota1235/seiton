import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AWSExternalIdField } from './aws-external-id-field'

const meta = {
  title: 'Dashboard/Integrations/AWSExternalIdField',
  component: AWSExternalIdField,
  tags: ['autodocs'],
  args: {
    externalId: 'seiton-tz4a98xxat96iws9zmbrgj3a',
  },
} satisfies Meta<typeof AWSExternalIdField>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
