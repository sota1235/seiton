# Storybook ガイド

## 概要

`apps/web/` の UI コンポーネントを Storybook で独立開発・確認するための環境。
モックデータを使い、外部サービスやDBに依存せずコンポーネントの見た目と振る舞いを検証できる。

## セットアップ

```bash
# 開発サーバー起動（http://localhost:6006）
pnpm storybook

# 静的ビルド
pnpm storybook:build
```

## 技術構成

- **Storybook 10** + `@storybook/nextjs-vite`
- Vite ベースで高速な HMR
- `next/image`, `next/link`, `next/navigation` の自動モック
- `tsconfig.json` の `paths`（`@/*`）を自動解決
- PostCSS / Tailwind CSS を自動処理

## ストーリーの書き方

### 基本テンプレート（CSF3）

```tsx
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { MyComponent } from './my-component'

const meta = {
  title: 'Dashboard/SectionName/MyComponent',
  component: MyComponent,
  tags: ['autodocs'],
} satisfies Meta<typeof MyComponent>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    // props をここに定義
  },
}
```

### title 命名規則

ページ階層に合わせる：

| ディレクトリ | title プレフィックス |
|---|---|
| `src/app/(dashboard)/integrations/components/` | `Dashboard/Integrations/` |
| `src/app/(dashboard)/inbox/components/` | `Dashboard/Inbox/` |
| `src/components/ui/` | `UI/` |

### タグ

- `tags: ['autodocs']` を付けると、props の型情報から自動ドキュメントが生成される

## モック方法

### Next.js 機能

`@storybook/nextjs-vite` が以下を自動モック：

- `useRouter()` / `usePathname()` / `useSearchParams()`
- `next/image`
- `next/link`
- `next/font`

`preview.ts` で `parameters.nextjs.appDirectory: true` を設定済み。

### fetch API

ストーリーの `meta.beforeEach` でグローバルモック：

```tsx
const meta = {
  // ...
  beforeEach: () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    return () => {
      globalThis.fetch = originalFetch
    }
  },
} satisfies Meta<typeof MyComponent>
```

### 型のモックデータ

DB スキーマの型（`InferSelectModel<typeof table>`）に基づいて手動定義する。
必要なフィールドをすべて埋めた `base` オブジェクトを作成し、各ストーリーでスプレッド構文で上書きするパターンを推奨：

```tsx
const baseItem = {
  id: 'item_001',
  organizationId: 'org_001',
  // ...全フィールド
}

export const Variant: Story = {
  args: {
    item: { ...baseItem, status: 'error' },
  },
}
```

## 対象 / 対象外コンポーネント

### 対象

- `'use client'` のクライアントコンポーネント
- props でデータを受け取る presentational コンポーネント
- UI パーツ（ボタン、カード、バッジ等）

### 対象外（現時点）

- サーバーコンポーネント（`auth()`, `db.query` 等のサーバーサイド依存が重い）
- レイアウトコンポーネント（セッション依存）

サーバーコンポーネントの UI 部分を presentational コンポーネントとして切り出した場合は、そのコンポーネントをストーリー化する。
