# 形式検証（Lean）

破られてはいけない判定を [Lean](https://lean-lang.org/) で書き、性質を証明している。Lean が初めてでも直せるように、読み方と手順をまとめる。採用した理由は [ADR 030](../adr/030-formal-verification-with-lean.md) を参照。

## 仕組み

1. `formal/Seiton/*.lean` に、判定（`def decide`）と守りたい性質（`theorem`）を書く。証明が通らなければビルドが失敗する
2. `formal/src/*.formal.test.ts` で、本物の TypeScript と Lean に同じ入力を渡し、答えが同じかを確かめる

| 判定 | 本物 | Lean | 突き合わせ |
|---|---|---|---|
| ログイン時の組織の判定 | `packages/db/src/services/sign-in-decision.ts` | `formal/Seiton/SignIn.lean` | 全 120 通り |
| 未ログインの人の入口の判定 | `apps/web/src/lib/page-access.ts` | `formal/Seiton/PageAccess.lean` | 自動生成した 10 万件 |

## 証明していること

**ログイン時の組織の判定**

- 既存の組織に管理者として入れるのは、その組織に管理者として招待された人だけ
- 入れる組織は、招待した組織か、ドメインを許可している組織だけ
- 外された人は、招待がなければ戻れない
- 新しい組織を作れるのは、デプロイ時に指定された人だけ

**未ログインの人の入口の判定**

- `/login`・`/docs`・`/api` 以外のどのパスも、必ずログイン画面へ送る。API トークンのヘッダを付けても変わらない
- API トークンのヘッダがなければ、通る API は `/api/internal/` と CLI のログイン・更新・ログアウトだけ
- API は、リダイレクトで答えない。通すか、401 で断るかのどちらかになる。画面の `fetch` はリダイレクトを追うため、ログイン画面（200）が返ると、画面は保存できたと受け取ってしまう

## 証明していないこと

| 対象 | 代わりに確かめるもの |
|---|---|
| 判定に渡す事実を、DB から正しく集めているか | `sign-in-service.integration.test.ts` |
| `proxy.ts` が、すべてのページで実際に動くか | `apps/web/e2e/unauthenticated-access.spec.ts`（すべてのページと API にリクエストを送る） |
| 入口を通った API が、無効なトークンを拒否するか | `api-token-access.test.ts` |
| ログイン済みの人が、他の組織のデータを見られないか | 対象外 |
| 同時に実行したとき | 統合テスト。Lean では扱わない |

公開デモ（`DEMO_MODE`）はログインなしで画面を見せるためのもので、この判定を通らない。

## 動かし方

[elan](https://github.com/leanprover/elan)（Lean のバージョン管理）を入れると、`formal/lean-toolchain` のバージョンが自動で使われる。

```bash
pnpm test:formal
```

突き合わせが失敗すると `FORMAL_SEED=...` が表示される。同じ値を環境変数に指定すると、同じ入力で再現できる。

## 判定を変えるとき

1. TypeScript と Lean の `decide` を両方直す
2. `pnpm test:formal` を実行する
3. 証明が失敗したら、**まず判定が間違っていないかを疑う。** 定理の条件を緩めて通すのは、守りたい性質そのものを変えるときだけにする

レビューでは、証明の中身（`by` より後ろ）より、`theorem` の文が守りたいことを表しているかを見る。証明の正しさは Lean が検査する。

## 読み方

| 書き方 | 意味 |
|---|---|
| `structure` | 項目の集まり（TypeScript のオブジェクトの型） |
| `inductive` | いくつかの種類のどれか（TypeScript のユニオン型） |
| `(h : 条件)` | 「この条件が成り立つとき」 |
| `∨` / `≠` | または / 等しくない |
| `grind` / `simp_all` | 自動で証明する命令 |
| `sorry` | 証明の省略。使うとビルドが失敗する |
