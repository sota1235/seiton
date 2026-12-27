import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LinkedCredentialsSection, type LinkedCredential } from './linked-credentials-section'

const credential: LinkedCredential = {
  id: 'cred-1',
  name: '本番デプロイ用',
  serviceName: 'GitHub',
  keyTypeName: 'Deploy Key',
  identifierHint: 'abcd',
  sensitivityLevel: 'high',
  status: 'active',
  issuerStatus: null,
  issuerMissingSince: null,
  plannedAction: null,
}

const meta = {
  title: 'Dashboard/Inventory/Detail/LinkedCredentialsSection',
  component: LinkedCredentialsSection,
  tags: ['autodocs'],
  args: { credentials: [credential], onRegister: () => {} },
} satisfies Meta<typeof LinkedCredentialsSection>

export default meta
type Story = StoryObj<typeof meta>

export const Linked: Story = {}

/** 入れ替え後も、アーカイブした古い鍵の紐付けは残る */
export const Multiple: Story = {
  args: {
    credentials: [credential, { ...credential, id: 'cred-2', name: null, identifierHint: 'wxyz', status: 'archived' }],
  },
}

export const Unlinked: Story = { args: { credentials: [] } }
