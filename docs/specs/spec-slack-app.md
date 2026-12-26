# Slack App 詳細仕様（apps/slack-app）

## 1. 概要

Slack との双方向通信を一手に担うサービス。

- **受信**: Slack Events API（メッセージ・アプリメンション）、Slack Interactivity（ボタン・モーダル）
- **送信**: JIT Enrichment DM の完了・転送メッセージ
- **内部連携**: 受信したイベント・インタラクションのデータを `web` の Internal API に委譲

> **未実装の部分**: 最初の DM を送る導線（§3.1・§3.2 の自動特定）、関連ノートの選択（§3.4）、リスク通知（§4 と `risk_*` / `enrichment_note_select` ハンドラ）は構想で、今のコードにはない。本文に出てくる Pub/Sub と Inbox アイテムは、実装するときに pg-boss のキュー（[ADR 005](../adr/005-postgres-scan-queue.md)）と導出タスク（[ADR 008](../adr/008-two-state-inventory-lifecycle.md)）に合わせて見直す。

---

## 2. Slack App の設定

| 項目 | 設定値 |
| --- | --- |
| Bot Scopes | `chat:write`, `im:write`, `users:read`, `users:read.email` |
| Event Subscriptions | `message.im`（DM返信受信） |
| Interactivity & Shortcuts | 有効（Request URL: `https://<slack-app-url>/slack/events`） |
| エンドポイント | `POST /slack/events`（Bolt.js が Events API・Interactivity を統合処理） |

---

## 3. JIT Enrichment フロー

未紐付け NHI を検知した際に、Secret を設置したユーザーへ Slack DM で情報入力を依頼する。

### 3.1 DM 送信トリガー（未実装）

以下いずれかの契機で送信する。

1. **自動**: scanner-job が新たな Location を検知 → Pub/Sub `risk-flagged` → slack-app が送信
2. **手動**: Web UI の Inbox から「Slack で確認を送る」ボタン → `POST /api/internal/inbox` 経由でトリガー

### 3.2 送信先の特定

1. Location の種別に応じてコミッター/設定者を特定する
   - **GitHub Actions Secret**: Secret を最後に更新したコミットの author
   - **Google Cloud Secret Manager**: Secret の最終更新者（`updatedBy` メタデータ）
   - **AWS Secrets Manager**: Secret の最終更新者（CloudTrail / タグ情報）
2. メールアドレス → Slack User ID に変換（`users.lookupByEmail` API）
3. 変換できない場合: Inbox に `unlinked` アイテムを作成するのみ（DM 送信はスキップ）。担当者の特定・対応は Web UI から手動で行う

### 3.3 DM メッセージフォーマット（Block Kit）

```
seitonが新しいシークレットを検知しました 🔍

📍 場所: GitHub Actions Secret — `STRIPE_KEY` (repo-A)
🕐 検知日時: 2025-01-10 10:00

このシークレットについて教えてください。
以下のボタンから回答するか、「わからない」を選択してください。
```

**ボタン群（1行目）**
- `✏️ 入力して回答する` → モーダルを開く
- `❓ わからない / 担当者でない` → 担当者変更フローへ

### 3.4 Enrichment モーダル（回答フォーム）

`✏️ 入力して回答する` を押した際に開くモーダル。

```
シークレットの情報を入力してください

何のキーですか？ *
  [サービス名を入力: Stripe, AWS, Google Cloud, GitHub, etc...]
  [種別を選択 ▼: API Key / IAM Access Key / Service Account Key / Webhook Secret / Other]

用途・目的 *
  [テキスト入力: 例）本番決済処理]

どのようなデータへのどのような権限を持ちますか？ *
  [テキスト入力: 例）全決済データの読み書き・払い戻し操作]

管理チーム / オーナー *
  [Slack ユーザー/チャンネル選択]

機密性レベル *
  ○ Critical（本番データへの広範なアクセス）
  ○ High（本番データへの限定的アクセス）
  ○ Medium（ステージング環境）
  ○ Low（開発・テスト用）

関連ノート（任意）
  [検索して選択 ▼: 決済基盤 / 社内バッチ基盤 / ...]

                              [キャンセル] [送信する]
```

**関連ノート**
- `external_select`（検索型セレクト）で実装する。`static_select` は選択肢 100 件までという Slack の仕様上限があるため使用しない
- Bolt の options ハンドラで `GET /api/internal/notes?q=<入力値>` を呼び、active なノートの候補を返す
- 選択値は `POST /api/internal/enrichment` の `noteId` として送信し、web 側で `note_credentials` に追加する
- ノートの詳細は `docs/specs/spec-note.md` を参照

### 3.5 回答後の処理

1. モーダル送信 → `POST /api/internal/enrichment` を呼び出して NHI を更新
2. web 側で:
   - `identity_credentials` テーブルに Credential を登録
   - `nhi_links` で **検知されているすべての同一 Credential の Location** と紐付け（後述）
   - 紐付いた Location は、Inbox の `unlinked` から自動で消える（導出のため更新は不要）
3. slack-app が DM で完了メッセージを送信:
   ```
   ✅ 登録ありがとうございます！
   STRIPE_KEY の情報を登録しました。
   詳細は seiton で確認できます → [詳細を見る]
   ```

### 3.6 複数 Location への一括紐付け

1 つの Credential（例: Stripe API Key）が複数の Location（複数リポジトリなど）に設置されている場合、**1 回の Enrichment 回答で全 Location を紐付ける**。

**同一 Credential の Location 判定ロジック**
- `identifier`（Secret 名）が完全一致し、かつ
- 同じ `organization_id` に属する未紐付け Location

**モーダルへの追加表示**
同一 `identifier` を持つ未紐付け Location が複数存在する場合、モーダル下部に確認セクションを追加表示する。

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
他にも同じ名前のシークレットが見つかりました。
同じキーが設置されている場合はチェックしてください。

☑ GitHub Actions Secret — STRIPE_KEY (repo-B)
☑ GitHub Actions Secret — STRIPE_KEY (repo-C)
□ GitHub Actions Secret — STRIPE_KEY (repo-staging)
```

チェックされた Location すべてを同一 Credential として `nhi_links` に登録する。

### 3.6 「わからない / 担当者でない」フロー

1. ボタン押下 → 担当者選択モーダルを表示
   ```
   担当者を教えてください
   [Slack ユーザー選択]
                [キャンセル] [送信する]
   ```
2. 担当者を選択 → 選択されたユーザーに同じ DM を転送
3. 元の送信先ユーザーには「転送しました」メッセージを送信
4. 転送は最大 2 回（無限ループ防止）。2 回目でも未回答 → Inbox アイテムをエスカレーション状態に更新

---

## 4. リスク通知フロー（未実装）

Pub/Sub `risk-flagged` トピックを購読し、リスク検知時に関係者へ通知する。

### 4.1 通知メッセージフォーマット

通知先: NHI の実効的な管理チーム・管理者（未登録の場合は送信スキップ、Inbox のみ更新）

```
⚠️ リスクが検知されました

📍 GitHub Actions Secret — `STRIPE_KEY` (repo-A)
📓 ノート: 決済基盤
🚨 重要度: High
📋 内容: ローテーションから 180 日が経過しています

対応をお願いします:
[対応済みにする]  [詳細を見る]  [スヌーズ (7日)]
```

`📓 ノート:` 行は、対象 NHI がノートに所属している場合のみ表示する。

### 4.2 通知先の決定ロジック

実効値（`docs/specs/spec-note.md` §5）で解決した管理チーム・管理者の**和集合**に通知する。

1. NHI に管理チームが登録されている → チームメンバー全員（または DM ではなくチャンネル投稿）
2. NHI の管理者（`credential_admins` / `location_admins`）→ 各ユーザーに DM
3. 所属ノートの管理チーム・管理者（`note_admins`）→ 同上。NHI 側が未登録でもノート側に登録があれば通知される
4. いずれも未登録 → 送信スキップ（Inbox アイテムのみ作成）

---

## 5. Interactivity ハンドラ一覧

Bolt.js の `action` / `view` ハンドラとして実装する。

| ハンドラ種別 | action_id / callback_id | 処理内容 |
| --- | --- | --- |
| ボタン | `enrichment_open_modal` | Enrichment モーダルを開く |
| ボタン | `enrichment_not_owner` | 担当者変更モーダルを開く |
| モーダル送信 | `enrichment_submit` | Enrichment データを web API に送信 |
| options（external_select） | `enrichment_note_select` | 入力値で `GET /api/internal/notes?q=` を呼び、ノート候補を返す |
| モーダル送信 | `reassign_owner_submit` | 担当者変更・DM 転送処理 |
| ボタン | `risk_resolved` | リスクを対応済みにする（`PATCH /api/inbox/:id`） |
| ボタン | `risk_snooze` | リスクをスヌーズ（`POST /api/inbox/:id/snooze`） |

---

## 6. エンドポイント

| メソッド | パス | 概要 |
| --- | --- | --- |
| `POST` | `/slack/events` | Bolt.js のメインハンドラ（Events API + Interactivity の統合受付） |
| `GET` | `/health` | ヘルスチェック |
