import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CredentialEditForm } from './credential-edit-form'

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/CredentialEditForm',
  component: CredentialEditForm,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CredentialEditForm>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    initialData: {
      serviceName: 'Deploy Bot',
      keyType: 'pat',
      purpose: 'CI/CD デプロイ用',
      permissions: 'repo, admin:org',
      ownerTeamId: 'team-1',
      sensitivityLevel: 'high',
      rotationPeriodDays: '90',
      lastRotatedAt: '2025-01-15',
    },
    onSubmit: async () => {},
    onCancel: () => {},
    isSubmitting: false,
  },
}

export const Empty: Story = {
  args: {
    initialData: {
      serviceName: '',
      keyType: 'pat',
      purpose: '',
      permissions: '',
      ownerTeamId: '',
      sensitivityLevel: 'medium',
      rotationPeriodDays: '',
      lastRotatedAt: '',
    },
    onSubmit: async () => {},
    onCancel: () => {},
    isSubmitting: false,
  },
}

export const Submitting: Story = {
  args: {
    initialData: {
      serviceName: 'Deploy Bot',
      keyType: 'pat',
      purpose: 'CI/CD',
      permissions: 'repo',
      ownerTeamId: 'team-1',
      sensitivityLevel: 'high',
      rotationPeriodDays: '90',
      lastRotatedAt: '2025-01-15',
    },
    onSubmit: async () => {},
    onCancel: () => {},
    isSubmitting: true,
  },
}
