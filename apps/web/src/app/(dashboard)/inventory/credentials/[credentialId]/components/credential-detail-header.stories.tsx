import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CredentialDetailHeader } from './credential-detail-header'

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/CredentialDetailHeader',
  component: CredentialDetailHeader,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CredentialDetailHeader>

export default meta
type Story = StoryObj<typeof meta>

export const Active: Story = {
  args: {
    serviceName: 'Deploy Bot',
    keyType: 'pat',
    status: 'active',
    onEdit: () => {},
    onDelete: () => {},
  },
}

export const Revoked: Story = {
  args: {
    serviceName: 'Legacy CI Token',
    keyType: 'api_key',
    status: 'revoked',
    onEdit: () => {},
    onDelete: () => {},
  },
}

export const LongServiceName: Story = {
  args: {
    serviceName: 'firebase-adminsdk-5hs3l@sota1235-bot.iam.gserviceaccount.com',
    keyType: 'service_account',
    status: 'active',
    onEdit: () => {},
    onDelete: () => {},
  },
}
