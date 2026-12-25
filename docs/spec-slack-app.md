# Slack App 詳細仕様（apps/slack-app）

## 1. 概要

Slack との双方向通信を一手に担うサービス。

- **受信**: Slack Events API（メッセージ・アプリメンション）、Slack Interactivity（ボタン・モーダル）
- **送信**: JIT Enrichment DM、リスク通知
- **内部連携**: 受信したイベント・インタラクションのデータを `web` の Internal API に委譲

---

## 2. Slack App の設定

| 項目 | 設定値 |
| --- | --- |
| Bot Scopes | `chat:write`, `im:write`, `users:read`, `users:read.email`（`users:read.email` は、回答した人を seiton のユーザーに対応付けるために web が使う。§7） |
| Event Subscriptions | `message.im`（DM返信受信） |
| Interactivity & Shortcuts | 有効（Request URL: `https://<slack-app-url>/slack/events`） |
| エンドポイント | `POST /slack/events`（Bolt.js が Events API・Interactivity を統合処理） |

---

## 3. JIT Enrichment フロー

未紐付け NHI を検知した際に、Secret を設置したユーザーへ Slack DM で情報入力を依頼する。

### 3.1 DM 送信トリガー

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
- ノートの詳細は `docs/spec-note.md` を参照

### 3.5 回答後の処理

1. モーダル送信 → `POST /api/internal/enrichment` を呼び出して NHI を更新
2. web 側で:
   - `identity_credentials` テーブルに Credential を登録
   - `nhi_links` で **検知されているすべての同一 Credential の Location** と紐付け（後述）
   - 対応する Inbox `unlinked` アイテムをすべて `resolved` に更新
   - Pub/Sub `enrichment-completed` を発行（→ risk-assessment-job が再評価）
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
2. 担当者を選択 → 選択されたユーザーに同じ DM を転送（`POST /api/internal/send-dm`。宛先にできるのは Slack のユーザーだけで、チャンネルは指定できない）
3. 元の送信先ユーザーには「転送しました」メッセージを送信
4. 転送は最大 2 回（無限ループ防止）。2 回目でも未回答 → Inbox アイテムをエスカレーション状態に更新（**未実装**。現状は転送回数を数えていない）

---

## 4. リスク通知フロー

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

実効値（`docs/spec-note.md` §5）で解決した管理チーム・管理者の**和集合**に通知する。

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

---

## 7. web との通信（Internal API）

slack-app は DB に接続せず、すべて web の Internal API（`/api/internal/*`。`docs/spec-web.md` §3.8）を呼ぶ。接続先は `WEB_API_BASE_URL` で指定する。

### 7.1 認証

- `Authorization: Bearer <INTERNAL_API_SECRET>`（web と同じ値を設定する）
- デプロイ環境では web の前段に IAP があるため、`WEB_API_ID_TOKEN_AUDIENCE` が設定されている場合は、サービスアカウントの自己署名 JWT（audience はリクエストの完全な URL）を `Proxy-Authorization` に付ける
- リダイレクトには従わない（`redirect: 'manual'`）。ログイン画面などへのリダイレクトを成功と取り違えず、共有シークレットを別の URL へ送らないため。3xx はエラーとして扱う

### 7.1.1 Slack クライアントの設定

Bolt に渡す `clientOptions` で `attachOriginalToWebAPIRequestError: false` を指定する。既定のままだと、Slack への通信エラーのエラーオブジェクトにリクエストヘッダ（ボットトークン）が含まれ、ハンドラがエラーをログに出したときにトークンがログに残る（`docs/spec-web.md` §3.8「Slack クライアントの設定」）。

### 7.2 操作対象の組織

**slack-app は組織を指定しない。** 操作対象の組織は web の `SLACK_ORGANIZATION_ID` で決まる。以前 slack-app が持っていた `DEFAULT_ORGANIZATION_ID` と、リクエストの `x-organization-id` ヘッダは廃止した（共有シークレットを持つ呼び出し元が任意の組織を指定できたため）。

### 7.3 ボタン・モーダルが持つ値

Slack のボタンの `value` とモーダルの `private_metadata` は、利用者の端末を経由して戻ってくる値である。書き換えられても越権にならないよう、持たせるのは Location の ID だけにする（組織は持たせない）。

| 場所 | 値 |
| --- | --- |
| DM のボタン（`enrichment_open_modal` / `enrichment_not_owner`）の `value` | `{ "locationId": "..." }` |
| Enrichment モーダルの `private_metadata` | `{ "locationId": "...", "cachedLocationDetail": {...}, "cachedTeams": [...] }`（`cached*` はサービス切り替え時の再描画用で、送信時には使わない） |
| 担当者変更モーダルの `private_metadata` | `{ "locationId": "..." }` |

- 以前の形式（`inboxItemId` や `organizationId` を含む値）のボタン・モーダルも受け付けるが、余分なキーは無視する
- 回答した人は Slack が署名したペイロードの `user.id` から取る（フォームや `private_metadata` の値は使わない）

### 7.4 表示する値のエスケープ

Location の識別子・パス・サービス名は外部サービスから取り込んだ値で、`<!channel>` のようなメンションやリンクの記法を含みうる。mrkdwn として表示する箇所では `@seiton/shared` の `escapeSlackMrkdwn` / `slackInlineCode` を通し、`verbatim: true` を指定する（Enrichment モーダルの対象表示・同じ識別子の Location の選択肢・完了メッセージ）。選択肢の `plain_text` はそのまま渡してよい。
