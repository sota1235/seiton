import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DeploymentInfoSection } from './deployment-info-section'

const meta = {
  title: 'Dashboard/Settings/DeploymentInfoSection',
  component: DeploymentInfoSection,
  tags: ['autodocs'],
} satisfies Meta<typeof DeploymentInfoSection>

export default meta
type Story = StoryObj<typeof meta>

export const Deployed: Story = {
  args: {
    info: {
      commitSha: 'f2eb3ea1234567890abcdef1234567890abcdef1',
      shortCommitSha: 'f2eb3ea',
      branch: 'claude/auto-sync-credential-management-cif4l4',
      builtAt: '2026-08-16T13:34:16Z',
      commitUrl:
        'https://github.com/sota1235/seiton/commit/f2eb3ea1234567890abcdef1234567890abcdef1',
      isBuilt: true,
    },
  },
}

/** リポジトリが不明でリンクを張れない場合 */
export const WithoutCommitLink: Story = {
  args: {
    info: {
      commitSha: 'abcdef1234567',
      shortCommitSha: 'abcdef1',
      branch: 'main',
      builtAt: '2026-08-16T13:34:16Z',
      commitUrl: null,
      isBuilt: true,
    },
  },
}

/** ローカル開発（ビルド情報が焼き込まれていない） */
export const LocalDevelopment: Story = {
  args: {
    info: {
      commitSha: null,
      shortCommitSha: null,
      branch: null,
      builtAt: null,
      commitUrl: null,
      isBuilt: false,
    },
  },
}
