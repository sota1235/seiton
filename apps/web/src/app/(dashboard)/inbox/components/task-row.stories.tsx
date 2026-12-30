import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { List } from '@/components/ui/list'
import { TaskRow } from './task-row'

const meta: Meta<typeof TaskRow> = {
  title: 'Dashboard/Inbox/TaskRow',
  component: TaskRow,
  tags: ['autodocs'],
  args: { showType: true },
  decorators: [
    (Story) => (
      <List>
        <Story />
      </List>
    ),
  ],
  parameters: {
    nextjs: { appDirectory: true },
  },
}

export default meta
type Story = StoryObj<typeof TaskRow>

const leakSummary = {
  taskType: 'leaked',
  serviceName: 'AWS',
  keyTypeName: 'IAM Access Key',
  identifierHint: 'AKIAIOSFODNN7EXAMPLE',
  placeCount: 2,
  repository: 'example-inc/backend',
  detectedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
  isDismissed: false,
} as const

const leakedCredential = { ...leakSummary, credentialId: 'cred-leak', credentialName: 'ci-deploy', isSynced: true }

export const Leaked: Story = { args: { task: { ...leakedCredential, state: 'active' } } }

export const LeakedUnregistered: Story = {
  args: { task: { ...leakSummary, state: 'unregistered', leakId: 'leak-1' } },
}

export const LeakedInactive: Story = { args: { task: { ...leakedCredential, state: 'inactive' } } }

export const LeakedDismissed: Story = {
  args: { showType: false, task: { ...leakedCredential, state: 'active', isDismissed: true } },
}

export const LeakedNotConnected: Story = {
  args: { task: { taskType: 'leaked', state: 'not_connected', serviceName: 'AWS', keyCount: 3 } },
}

export const Unlinked: Story = {
  args: {
    task: {
      taskType: 'unlinked',
      locationId: 'loc-1',
      locationName: null,
      identifier: 'ghp_xxxx****abcd',
      serviceName: 'GitHub',
      typeName: 'Repository',
      path: 'org/repo',
      firstDetectedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}

const requestedTo = {
  locationId: 'loc-1',
  locationName: null,
  requestedToName: '鈴木 太郎',
  requestedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
}

/** Slack で入力を依頼している */
export const InputRequested: Story = {
  args: { ...Unlinked.args, canRequestInput: true, inputRequest: { ...requestedTo, status: 'waiting' } },
}

export const InputRequestDeclined: Story = {
  args: { ...Unlinked.args, canRequestInput: true, inputRequest: { ...requestedTo, status: 'declined' } },
}

export const RotationDue: Story = {
  args: {
    task: {
      taskType: 'rotation_due',
      credentialId: 'sub-1',
      credentialName: '本番デプロイ用トークン',
      serviceName: 'CI/CD Pipeline Token',
      keyTypeName: 'pat',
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
      credentialName: null,
      serviceName: 'Database Admin Key',
      keyTypeName: 'api_key',
      lastRotatedAt: null,
      rotationPeriodDays: 30,
      createdAt: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}

export const ExpiringSoon: Story = {
  args: {
    task: {
      taskType: 'expiring_soon',
      credentialId: 'sub-3',
      credentialName: '本番デプロイ用トークン',
      serviceName: 'Cloudflare',
      keyTypeName: 'Account API Token',
      identifierHint: 'abcd1234',
      rotationDueAt: null,
      issuerExpiresAt: new Date(Date.now() + 12.5 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}

export const Expired: Story = {
  args: {
    task: {
      taskType: 'expired',
      credentialId: 'sub-4',
      credentialName: '本番デプロイ用トークン',
      serviceName: 'Google Cloud',
      keyTypeName: 'Service Account Key',
      identifierHint: 'abcd1234',
      issuerExpiresAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}

export const NoteUnattached: Story = {
  args: {
    task: {
      taskType: 'note_unattached',
      credentialId: 'cred-1',
      credentialName: '本番デプロイ用トークン',
      serviceName: 'Stripe',
      keyTypeName: 'API Key',
      identifierHint: 'abcd',
      createdAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}

export const NoteUnattachedWithoutHint: Story = {
  args: {
    task: {
      taskType: 'note_unattached',
      credentialId: 'cred-2',
      credentialName: '本番デプロイ用トークン',
      serviceName: 'AWS',
      keyTypeName: 'IAM Access Key',
      identifierHint: null,
      createdAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}

// GCP SA キー等はヒントが 40 文字になる。狭い画面でバッジが潰れず、ヒント側が省略されることを確認する
export const RevokePendingLongHint: Story = {
  args: {
    task: {
      taskType: 'revoke_pending',
      credentialId: 'cred-3',
      credentialName: '本番デプロイ用トークン',
      serviceName: 'Google Cloud',
      keyTypeName: 'Service Account Key',
      identifierHint: '60d3bf5bc15fee8c129b82f672f1153da46d0213',
      createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}

export const UnlinkedLongIdentifier: Story = {
  args: {
    task: {
      taskType: 'unlinked',
      locationId: 'loc-2',
      locationName: null,
      identifier: 'ghp_this_is_a_very_long_identifier_that_should_be_truncated_in_the_ui',
      serviceName: 'GitHub',
      typeName: 'Repository Secret',
      path: 'organization/repository-with-a-very-long-name/.github/workflows/deploy.yml',
      firstDetectedAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    },
  },
}

export const LinksAllDead: Story = {
  args: {
    task: {
      taskType: 'links_all_dead',
      credentialId: 'sub-10',
      credentialName: '本番デプロイ用トークン',
      serviceName: 'Stripe',
      keyTypeName: 'Secret Key',
      identifierHint: 'ab12',
      createdAt: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString(),
      apiDisabledLocationCount: 0,
    },
  },
}

/** 設置先の API が無効化された場合。中のシークレットが残っている可能性を案内する */
export const LinksAllDeadByDisabledApi: Story = {
  args: {
    task: {
      taskType: 'links_all_dead',
      credentialId: 'sub-11',
      credentialName: '本番デプロイ用トークン',
      serviceName: 'Stripe',
      keyTypeName: 'Secret Key',
      identifierHint: 'ab12',
      createdAt: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString(),
      apiDisabledLocationCount: 1,
    },
  },
}

/** 種別ごとのタブでは、バッジを出さない */
export const WithoutType: Story = {
  args: { ...Expired.args, showType: false },
}

export const CanCreateIssue: Story = {
  args: { ...RotationDue.args, canManageIssues: true },
}

/** まとめて操作できる一覧で、選んだ行 */
export const Selected: Story = {
  args: { ...CanCreateIssue.args, selection: { checked: true, disabled: false, onChange: () => {} } },
}

export const IssueFailed: Story = {
  args: { ...Selected.args, actionError: 'GitHub に接続できませんでした' },
}

export const WithIssue: Story = {
  args: {
    ...RotationDue.args,
    canManageIssues: true,
    issueLink: {
      id: 'link-1',
      subjectType: 'credential',
      subjectId: 'sub-1',
      number: '12',
      url: 'https://github.com/my-org/security-tasks/issues/12',
      status: 'open',
      assignee: 'alice',
    },
  },
}

/** Issue は閉じられたが、対応が必要な状態が残っている */
export const IssueClosed: Story = {
  args: { ...WithIssue.args, issueLink: { ...WithIssue.args!.issueLink!, status: 'closed' } },
}

export const IssueUnavailable: Story = {
  args: { ...WithIssue.args, issueLink: { ...WithIssue.args!.issueLink!, status: 'unavailable', assignee: null } },
}
