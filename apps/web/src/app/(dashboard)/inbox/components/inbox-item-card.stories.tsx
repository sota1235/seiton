import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { InboxItemCard } from './inbox-item-card'
import type { InboxItem } from './inbox-item-card'

const meta = {
  title: 'Dashboard/Inbox/InboxItemCard',
  component: InboxItemCard,
  tags: ['autodocs'],
  args: {
    onResolve: fn(),
    onSnooze: fn(),
    onDismiss: fn(),
    onSendSlackDm: fn(),
    isLoading: false,
  },
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof InboxItemCard>

export default meta
type Story = StoryObj<typeof meta>

const now = new Date()

const baseItem: InboxItem = {
  id: 'inbox_001',
  type: 'risk',
  status: 'open',
  severity: 'high',
  title: 'GitHub PAT に過剰な権限が付与されています',
  description: 'ghp_****xxxx に repo, admin:org, write:packages スコープが含まれています。最小権限の原則に違反しています。',
  locationId: 'loc_001',
  substanceId: 'sub_001',
  riskId: 'risk_001',
  slackDmSentAt: null,
  createdAt: new Date(now.getTime() - 30 * 60000).toISOString(),
}

export const Risk: Story = {
  args: {
    item: { ...baseItem },
  },
}

export const RiskCritical: Story = {
  args: {
    item: {
      ...baseItem,
      id: 'inbox_002',
      severity: 'critical',
      title: 'サービスアカウントキーが90日以上ローテーションされていません',
      description: 'GCP サービスアカウント sa-prod@project.iam の鍵が 120 日経過しています。即座にローテーションしてください。',
    },
  },
}

export const Unlinked: Story = {
  args: {
    item: {
      ...baseItem,
      id: 'inbox_003',
      type: 'unlinked',
      severity: 'medium',
      title: '未紐付けの GitHub PAT が検出されました',
      description: 'ghp_****abcd がリポジトリ my-org/api-server で使用されていますが、所有者が特定できません。',
      riskId: null,
      createdAt: new Date(now.getTime() - 2 * 3600000).toISOString(),
    },
  },
}

export const RotationDue: Story = {
  args: {
    item: {
      ...baseItem,
      id: 'inbox_004',
      type: 'rotation_due',
      severity: 'medium',
      title: 'AWS IAM アクセスキーのローテーション期限が近づいています',
      description: 'AKIA****WXYZ の最終ローテーションから 85 日経過しています。ポリシーでは 90 日以内のローテーションが必要です。',
      riskId: null,
      createdAt: new Date(now.getTime() - 24 * 3600000).toISOString(),
    },
  },
}

export const Audit: Story = {
  args: {
    item: {
      ...baseItem,
      id: 'inbox_005',
      type: 'audit',
      severity: 'low',
      title: 'サービスアカウントの棚卸しが必要です',
      description: 'deploy-bot@project.iam の最終確認から 180 日が経過しています。',
      riskId: null,
      createdAt: new Date(now.getTime() - 3 * 24 * 3600000).toISOString(),
    },
  },
}

export const WithoutDescription: Story = {
  args: {
    item: {
      ...baseItem,
      id: 'inbox_006',
      description: null,
    },
  },
}

export const Loading: Story = {
  args: {
    item: { ...baseItem },
    isLoading: true,
  },
}

export const SeverityLow: Story = {
  args: {
    item: {
      ...baseItem,
      id: 'inbox_007',
      severity: 'low',
      title: '使用頻度の低い GitHub Deploy Key が検出されました',
      description: '過去30日間にアクセスがありません。不要であれば削除を検討してください。',
    },
  },
}

export const UnlinkedWithSlackAction: Story = {
  args: {
    item: {
      ...baseItem,
      id: 'inbox_008',
      type: 'unlinked',
      severity: 'medium',
      title: '未紐付けの GitHub PAT が検出されました',
      description: 'ghp_****abcd がリポジトリ my-org/api-server で使用されていますが、所有者が特定できません。',
      riskId: null,
      slackDmSentAt: null,
      createdAt: new Date(now.getTime() - 2 * 3600000).toISOString(),
    },
  },
}

export const UnlinkedSlackDmSent: Story = {
  args: {
    item: {
      ...baseItem,
      id: 'inbox_009',
      type: 'unlinked',
      status: 'in_progress',
      severity: 'medium',
      title: '未紐付けの GitHub PAT が検出されました',
      description: 'ghp_****abcd がリポジトリ my-org/api-server で使用されていますが、所有者が特定できません。',
      riskId: null,
      slackDmSentAt: new Date(now.getTime() - 30 * 60000).toISOString(),
      createdAt: new Date(now.getTime() - 2 * 3600000).toISOString(),
    },
  },
}
