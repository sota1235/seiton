import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ReplacementInProgressSection } from './replacement-in-progress-section'

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/ReplacementInProgressSection',
  component: ReplacementInProgressSection,
  tags: ['autodocs'],
  args: { replaces: { id: 'cred-1', name: '本番デプロイ用 GitHub PAT' }, serviceName: 'GitHub' },
} satisfies Meta<typeof ReplacementInProgressSection>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const Unnamed: Story = { args: { replaces: { id: 'cred-1', name: null } } }
