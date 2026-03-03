import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { SubstanceEditForm } from './substance-edit-form'

const meta = {
  title: 'Dashboard/Inventory/SubstanceDetail/SubstanceEditForm',
  component: SubstanceEditForm,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SubstanceEditForm>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    initialData: {
      serviceName: 'Deploy Bot',
      keyType: 'pat',
      purpose: 'CI/CD デプロイ用',
      permissions: 'repo, admin:org',
      ownerTeamName: 'Platform',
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
      ownerTeamName: '',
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
      ownerTeamName: 'Platform',
      sensitivityLevel: 'high',
      rotationPeriodDays: '90',
      lastRotatedAt: '2025-01-15',
    },
    onSubmit: async () => {},
    onCancel: () => {},
    isSubmitting: true,
  },
}
