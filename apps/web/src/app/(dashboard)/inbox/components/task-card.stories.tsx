import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { TaskCard } from './task-card'

const meta: Meta<typeof TaskCard> = {
  title: 'Dashboard/Inbox/TaskCard',
  component: TaskCard,
  tags: ['autodocs'],
  parameters: {
    nextjs: { appDirectory: true },
  },
}

export default meta
type Story = StoryObj<typeof TaskCard>

export const Unlinked: Story = {
  args: {
    task: {
      taskType: 'unlinked',
      locationId: 'loc-1',
      identifier: 'ghp_xxxx****abcd',
      integrationType: 'github',
      locationType: 'deploy_key',
      path: 'org/repo',
      firstDetectedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}

export const RotationDue: Story = {
  args: {
    task: {
      taskType: 'rotation_due',
      credentialId: 'sub-1',
      serviceName: 'CI/CD Pipeline Token',
      keyType: 'pat',
      lastRotatedAt: new Date(Date.now() - 100 * 24 * 60 * 60 * 1000).toISOString(),
      rotationPeriodDays: 90,
      createdAt: new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}

export const RotationDueNeverRotated: Story = {
  args: {
    task: {
      taskType: 'rotation_due',
      credentialId: 'sub-2',
      serviceName: 'Database Admin Key',
      keyType: 'api_key',
      lastRotatedAt: null,
      rotationPeriodDays: 30,
      createdAt: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}

export const UnlinkedLongIdentifier: Story = {
  args: {
    task: {
      taskType: 'unlinked',
      locationId: 'loc-2',
      identifier: 'ghp_this_is_a_very_long_identifier_that_should_be_truncated_in_the_ui',
      integrationType: 'github',
      locationType: 'secret',
      path: 'organization/repository-with-a-very-long-name/.github/workflows/deploy.yml',
      firstDetectedAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}
