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
    keyTypeName: 'PAT',
    status: 'active',
    onEdit: () => {},
    onArchive: () => {},
    onRestore: () => {},
    onSetPlannedAction: () => {},
  },
}

export const Archived: Story = {
  args: {
    serviceName: 'Legacy CI Token',
    keyTypeName: 'API Key',
    status: 'archived',
    onEdit: () => {},
    onArchive: () => {},
    onRestore: () => {},
    onSetPlannedAction: () => {},
  },
}

/** 発行元で失効を検知した Credential。設置先の掃除 → アーカイブを促す状態 */
export const IssuerDead: Story = {
  args: {
    serviceName: 'Claude',
    keyTypeName: 'API Key',
    status: 'active',
    issuerStatus: 'expired',
    sourceIntegrationId: 'int-1',
    onEdit: () => {},
    onArchive: () => {},
    onRestore: () => {},
    onSetPlannedAction: () => {},
  },
}

/** 発行元同期対象で、発行元でまだ有効なためアーカイブ不可の状態 */
export const IssuerStillActive: Story = {
  args: {
    serviceName: 'Claude',
    keyTypeName: 'API Key',
    status: 'active',
    issuerStatus: 'active',
    sourceIntegrationId: 'int-1',
    onEdit: () => {},
    onArchive: () => {},
    onRestore: () => {},
    onSetPlannedAction: () => {},
  },
}

/** 廃止予定を宣言済みで、発行元の一覧からも消えている複合状態（バッジ併記） */
export const PlannedRevokeAndMissing: Story = {
  args: {
    serviceName: 'Claude',
    keyTypeName: 'Admin API Key',
    status: 'active',
    issuerMissingSince: '2026-08-01T00:00:00Z',
    plannedAction: 'revoke',
    sourceIntegrationId: 'int-1',
    onEdit: () => {},
    onArchive: () => {},
    onRestore: () => {},
    onSetPlannedAction: () => {},
  },
}

export const LongServiceName: Story = {
  args: {
    serviceName: 'firebase-adminsdk-5hs3l@sota1235-bot.iam.gserviceaccount.com',
    keyTypeName: 'Service Account',
    status: 'active',
    onEdit: () => {},
    onArchive: () => {},
    onRestore: () => {},
    onSetPlannedAction: () => {},
  },
}
