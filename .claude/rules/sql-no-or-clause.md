# SQL クエリで OR 句の使用を原則禁止

## 基本方針

Drizzle ORM を使用した DB クエリにおいて、**`or()` や `OR` 句の使用を原則禁止する**。
OR 句はインデックスを効果的に利用できず、フルテーブルスキャンを引き起こす可能性がある。

## なぜ OR を避けるべきか

- **インデックスが効かない**: `WHERE a = 1 OR b = 2` のような条件では、PostgreSQL は各条件に対応するインデックスを個別に使えず、Sequential Scan にフォールバックすることがある
- **パフォーマンス劣化**: データ量が増えるとクエリ時間が線形以上に増加する
- **プランナの予測困難**: OR 句があると PostgreSQL のクエリプランナが最適な実行計画を選択しにくくなる

## 代替手段

### 1. 条件ごとにクエリを分け、JS で統合する（推奨）

OR で結合する代わりに、各条件を独立したクエリとして実行し、結果を JS で重複排除して統合する。
統合後の結果に ORDER BY や LIMIT（ページング）が必要な場合は、DB 側で処理できるよう Drizzle の `union()` を使う。

```typescript
// NG: OR を使う
const rows = await db
  .select(fields)
  .from(table)
  .where(or(
    inArray(table.id, subquery1),
    inArray(table.teamId, subquery2),
  ))

// OK: 個別クエリ + JS で重複排除
const [byCondition1, byCondition2] = await Promise.all([
  db.select(fields).from(table).where(and(...base, inArray(table.id, subquery1))),
  db.select(fields).from(table).where(and(...base, inArray(table.teamId, subquery2))),
])

const seen = new Set<string>()
const merged = []
for (const row of [...byCondition1, ...byCondition2]) {
  if (!seen.has(row.id)) {
    seen.add(row.id)
    merged.push(row)
  }
}
```

### 2. IN 句にまとめる

同一カラムに対する複数の等値比較は `IN` に統合する（これは OR ではなく IN なので問題ない）。

```typescript
// NG
or(eq(table.status, 'active'), eq(table.status, 'pending'))

// OK
inArray(table.status, ['active', 'pending'])
```

## 例外

以下の場合は OR の使用を許容する（ただしコメントで理由を明記すること）：

1. **結果セットが十分に小さいことが保証されている場合**（数十件以下）
2. **対象テーブルのレコード数が十分に少ない場合**（マスタデータ等）
3. **クエリを分けると著しく複雑になり、可読性が大幅に低下する場合**

```typescript
// 許容例: マスタテーブル（数十件）に対する OR
// NOTE: teams テーブルは組織あたり数十件のため OR を許容
```

## Drizzle ORM での実装ルール

- `drizzle-orm` の `or()` 関数をインポートして使用しないこと
- `sql` テンプレート内で `OR` を直接記述しないこと
- コードレビューで OR 句を発見した場合は 「代替手段」の書き方への書き換えを検討すること
