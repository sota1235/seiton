import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteBodySection } from './note-body-section'

const meta = {
  title: 'Dashboard/Notes/NoteDetail/NoteBodySection',
  component: NoteBodySection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteBodySection>

export default meta
type Story = StoryObj<typeof meta>

export const WithBody: Story = {
  args: {
    body: '## 概要\n本番決済で使用するキー一式。\n\n## Revoke 手順\n1. Stripe ダッシュボードでキーを無効化\n2. 各リポジトリの Secret を削除\n3. このノートのメンバーからも除外',
    onSave: async () => true,
    isSaving: false,
  },
}

export const Empty: Story = {
  args: {
    body: null,
    onSave: async () => true,
    isSaving: false,
  },
}
