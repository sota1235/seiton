# データベースカラムの文字数・桁数上限ルール

## 基本方針

DBスキーマでカラムを定義する際、**そのカラムの役割から現実的にあり得ない長さのデータを受け付けないよう、必ず上限を設定すること**。

Drizzle ORM では `text()` の代わりに `varchar({ length: N })` を使用し、適切な上限を明示する。

## なぜ上限が必要か

- 異常なデータの混入を防ぐ（バグ、攻撃、誤操作）
- ストレージやインデックスの肥大化を予防する
- アプリケーション層だけでなく DB 層でもデータの整合性を担保する

## カラム種別ごとの上限ガイドライン

以下はあくまで目安であり、実際の業務要件に応じて調整すること。迷った場合は「現実的な最大値の 2〜3 倍」を目安に設定する。

| カラムの役割 | 推奨上限 | 備考 |
|---|---|---|
| ID（UUID v4） | 36 | ハイフン付き標準形式 `8-4-4-4-12` |
| ID（CUID2 / nanoid） | 36 | 生成ライブラリのデフォルト長を確認して設定 |
| メールアドレス | 254 | RFC 5321 準拠の最大長 |
| 人名 | 100 | 国際的な名前を考慮 |
| 組織名・チーム名 | 100 | |
| 表示名（displayName） | 200 | |
| ドメイン名 | 253 | RFC 1035 準拠 |
| URL / パス | 2048 | ブラウザの一般的な上限に準拠 |
| 短い説明（description） | 500 | |
| タイトル | 200 | |
| 列挙的な値（status, type, role, severity 等） | 50 | 将来の値追加にも余裕を持たせる |
| 識別子ヒント（identifier_hint） | 20 | 末尾数文字のみ保存する設計 |
| Slack User ID | 50 | Slack ID は通常 11 文字程度 |
| エラーメッセージ | 2000 | スタックトレース等を考慮 |
| JSON 文字列 | 用途に応じて設定 | `jsonb` 型の使用も検討すること |
| 自由記述テキスト（備考・コメント等） | 5000 | 本当に無制限が必要な場合のみ `text()` を許容 |

## 実装ルール

### 1. 新規カラム追加時

- **必ず `varchar({ length: N })` で上限を指定すること**
- `text()` の使用は原則禁止。やむを得ず使用する場合はコメントで理由を明記する

```typescript
// Good
name: varchar('name', { length: 100 }).notNull(),
email: varchar('email', { length: 254 }).notNull(),
status: varchar('status', { length: 50 }).notNull().default('active'),

// Bad - 上限なし
name: text('name').notNull(),
```

### 2. Zod バリデーションとの整合性

- API の入力バリデーション（Zod スキーマ）でも DB カラムと同じ上限を設定すること
- DB の上限とバリデーションの上限が乖離しないよう、定数として共有するのが望ましい

```typescript
// 定数定義の例
export const COLUMN_LIMITS = {
  NAME: 100,
  EMAIL: 254,
  DESCRIPTION: 500,
} as const;

// Zod スキーマでの使用
const schema = z.object({
  name: z.string().max(COLUMN_LIMITS.NAME),
  email: z.string().email().max(COLUMN_LIMITS.EMAIL),
});
```

### 3. 既存カラムの修正

- 既存の `text()` カラムを `varchar()` に変更する際は、マイグレーションが必要
- 既存データが新しい上限を超えていないか確認してからマイグレーションを実行すること
