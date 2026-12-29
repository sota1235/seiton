import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteBodySection } from './note-body-section'

const meta = {
  title: 'Dashboard/Notes/NoteDetail/NoteBodySection',
  component: NoteBodySection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-7xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteBodySection>

export default meta
type Story = StoryObj<typeof meta>

export const WithBody: Story = {
  args: {
    body: [
      '## 概要',
      '本番決済で使用するキー一式。詳細は [Runbook](https://example.com/runbook) を参照。',
      '',
      '## Revoke 手順',
      '1. Stripe ダッシュボードでキーを無効化',
      '2. 各リポジトリの Secret を削除',
      '3. このノートのメンバーからも除外',
    ].join('\n'),
    onSave: async () => true,
    isSaving: false,
  },
}

/** Markdown の書式が一通り含まれるメモ。テーブル・タスクリスト・コードブロックの見え方を確認する */
export const RichMarkdown: Story = {
  args: {
    body: [
      '## 対応状況',
      '',
      '- [x] ローテーション手順の整備',
      '- [ ] 監査ログの確認',
      '',
      '| Credential | 機密レベル |',
      '| --- | --- |',
      '| Stripe Secret Key | high |',
      '| Webhook Secret | medium |',
      '',
      '```sh',
      'aws iam delete-access-key --access-key-id AKIA...',
      '```',
      '',
      '> 停止時は決済が全面停止する。',
    ].join('\n'),
    onSave: async () => true,
    isSaving: false,
  },
}

/** 生 HTML や javascript: リンクが無害化されて描画されることを確認する */
export const UnsafeBody: Story = {
  args: {
    body: [
      '<script>alert("xss")</script>',
      '',
      '[クリックしてください](javascript:alert(1))',
      '',
      '![トラッキング画像](https://evil.example/pixel.png)',
    ].join('\n'),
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
