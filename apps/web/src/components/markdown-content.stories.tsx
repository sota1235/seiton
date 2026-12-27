import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { MarkdownContent } from './markdown-content'

const meta = {
  title: 'Components/MarkdownContent',
  component: MarkdownContent,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-3xl border rounded-lg p-4 bg-white">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MarkdownContent>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    source: [
      '## 概要',
      '本番決済で使用するキー一式。詳細は [Runbook](https://example.com/runbook) を参照。',
      '',
      '## Revoke 手順',
      '1. Stripe ダッシュボードでキーを無効化',
      '2. 各リポジトリの Secret を削除',
      '3. 関連ノート（/notes/example）の担当者へ連絡',
      '',
      '> 停止時は決済が全面停止するため、営業時間外に実施すること。',
      '',
      '```sh',
      'aws iam delete-access-key --access-key-id AKIA... --user-name payments',
      '```',
    ].join('\n'),
  },
}

export const GfmFeatures: Story = {
  args: {
    source: [
      '### 対応状況',
      '',
      '- [x] ローテーション手順の整備',
      '- [ ] 監査ログの確認',
      '',
      '| Credential | 機密レベル | 備考 |',
      '| --- | --- | --- |',
      '| Stripe Secret Key | high | `sk_live_****` |',
      '| Webhook Secret | medium | ~~廃止予定~~ |',
      '',
      '---',
      '',
      '連絡先: sre@example.com',
    ].join('\n'),
  },
}

/**
 * 危険な入力が無害化されることを確認するためのストーリー。
 * script / iframe などの生 HTML は文字列として表示され、
 * javascript: リンクや画像はリンク・画像として描画されない。
 */
export const UnsafeInput: Story = {
  args: {
    source: [
      '<script>alert("xss")</script>',
      '',
      '<iframe src="https://evil.example"></iframe>',
      '',
      '[クリックしてください](javascript:alert(1))',
      '',
      '[data URL](data:text/html,<script>alert(1)</script>)',
      '',
      '![トラッキング画像](https://evil.example/pixel.png)',
      '',
      '<img src=x onerror="alert(1)">',
    ].join('\n'),
  },
}

export const Empty: Story = {
  args: {
    source: '',
  },
}
