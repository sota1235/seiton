# Slack App 詳細仕様（apps/slack-app）

## 1. 概要

Slack との双方向通信を一手に担うサービス。

- **受信**: Slack Interactivity（ボタン・モーダル）。Events API のイベントは受けていない
- **送信**: JIT Enrichment DM の完了・転送メッセージ
- **内部連携**: 受信したイベント・インタラクションのデータを `web` の Internal API に委譲

> **未実装の部分**: 関連ノートの選択（§3.4 と `enrichment_note_select` ハンドラ）は今のコードにない。

---

## 2. Slack App の設定

Slack に登録する設定は、`apps/slack-app/manifest.json` を正とする（[ADR 040](../adr/040-slack-app-manifest-in-repository.md)）。権限・イベント・URL を変えるときは、同じ PR でこのファイルを直す。運用者は、seiton の更新に合わせてこのファイルを Slack に反映する（[slack-app-manifest.md](../guides/self-hosting/slack-app-manifest.md)）。

| 項目 | 設定値 |
| --- | --- |
| Bot Scopes | `chat:write`, `im:write`, `users:read`, `users:read.email`, `channels:read`, `groups:read`, `channels:join` |
| Event Subscriptions | 使わない |
| Interactivity & Shortcuts | 有効（Request URL: `https://<slack-app-url>/slack/events`） |
| エンドポイント | `POST /slack/events`（Bolt.js が Interactivity を処理する） |

manifest の中の URL は、仮のオリジン `https://slack-app.example.com` で始める。運用者のワークフローが、ここを自分の slack-app の URL に置き換える。

### 2.1 組織との関係

1 つのデプロイにつなぐ Slack App とワークスペースは 1 つで、同じデプロイの組織はすべてそれを使う（[ADR 032](../adr/032-one-slack-workspace-per-deployment.md)）。

- **seiton → Slack**: 通知先のチャンネルは、組織とチームごとに選ぶ（§7）
- **Slack → seiton**: 操作した人が在籍する組織として扱う（§2.2）

### 2.2 Slack のユーザーと seiton のメンバーの対応

操作のたびに、Slack のメールアドレスで在籍中のメンバーを引く。対応は保存しない（[ADR 035](../adr/035-resolve-slack-users-by-email.md)）。1 人が在籍できる組織は 1 つなので、人が決まれば組織も決まる。実装は `apps/web/src/lib/slack-members.ts`。

| 場合 | 動作 |
| --- | --- |
| メールアドレスが一致する在籍中のメンバーがいる | その人の操作として、その人の組織のデータだけを扱う |
| 一致する人がいない、組織から外れた、ゲスト、ほかのワークスペースの人、bot | 操作を断り、理由を DM で伝える（`NOT_A_MEMBER`） |
| Slack に確かめられない（権限の不足を含む） | 失敗として DM で伝え、web のログに原因を残す（`SLACK_UNAVAILABLE`） |

web の `SLACK_BOT_TOKEN` と、`users:read`・`users:read.email` の権限が必要。

---

## 3. JIT Enrichment フロー

未紐付けの Location の情報の入力を、詳しい人に Slack の DM で依頼する。依頼の持ち方と送り方を選んだ理由は [ADR 036](../adr/036-input-requests-by-dm.md) を参照。

### 3.1 依頼の送信

Task 画面の「未紐付け」の行から、人が手動で送る（`POST /api/input-requests`）。自動では送らない。

1. 相手を、組織に在籍中のメンバーから選ぶ。Location に管理者がいれば、はじめに選んでおく
2. web が、相手のメールアドレスから Slack のユーザーを引く（`users.lookupByEmail`）。見つからない、またはゲスト・退職者なら送らずに理由を返す（`NO_SLACK_ACCOUNT`）
3. 依頼を `input_requests` に記録し、同じトランザクションの中で DM を送る。送れなければ記録も残さない
4. すでに依頼していれば、宛先を置き換える

`SLACK_BOT_TOKEN` がなければ、画面に依頼のボタンを出さない。

### 3.2 依頼の状態

`input_requests` は Location ごとに今の依頼だけを持つ。過去の依頼は、Location の変更履歴（`input_request.send` / `input_request.decline`）に残る。

| 状態 | Task 画面の表示 | 次に進むきっかけ |
| --- | --- | --- |
| `waiting` | 〇〇 さんに依頼中 | 回答・転送・「わからない」・依頼し直し |
| `declined` | 〇〇 さんは「わからない」と回答 | 依頼し直し |

- Credential が紐付いた Location の依頼は、どの状態でも表示しない。紐付けを外したときは依頼の行も消し、前の依頼が戻らないようにする
- 1 人が送れるのは 1 時間に 30 件まで（転送と送り直しを含む）。監査ログの `input_request.send` で数え、超えたら Slack を呼ばずに断る（`TOO_MANY_REQUESTS`）。同時に送ると、少し超えることがある
- 転送と「わからない」は、今の宛先の人だけができる。前の宛先の人に残った DM からは断る（`REQUEST_NOT_CURRENT`）
- 「入力して回答する」は、宛先でなくても組織のメンバーならできる。画面からの登録と同じ権限だから

### 3.3 DM の内容

依頼した人（転送なら転送した人）の名前、Location の名前・設置先・パス、seiton の詳細画面へのリンクを載せる。名前などに含まれる `<` `>` `&` とバッククォートは無効にする。

| ボタン | 動作 |
| --- | --- |
| 入力して回答する | 入力モーダルを開く（§3.4） |
| ほかの人に頼む | 相手を選ぶモーダルを開き、転送する（§3.7） |
| わからない | `declined` にし、最初に依頼した人に DM で知らせる。知らせられなくても回答は受け付ける |

### 3.4 Enrichment モーダル（回答フォーム）

「入力して回答する」を押した際に開くモーダル。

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

用途・権限の欄にキーの値とみられる文字列があれば、API を呼ばず、モーダルを開いたまま該当の欄にエラーを出す（判定は [spec-web.md](spec-web.md) §3「キーの値の拒否」と同じ）。

回答した人が、作成した Credential の管理者になる。すでに紐付いている Location には登録できない。ボタンを押した時点と、送信した時点の両方で確かめ、「すでに登録されています」と DM で伝える。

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

候補が 10 件を超えるときは、Slack のチェックボックスの上限のため、複数選択のメニューで表示する（最大 100 件。超えた分は件数だけを伝える）。

チェックされた Location すべてを同一 Credential として `nhi_links` に登録する。チェックされなかった Location は紐付けない（`additionalLocationIds` に含めずに送る）。

### 3.7 転送

1. 「ほかの人に頼む」を押すと、相手を選ぶモーダルを表示する
2. 選ばれた人に同じ依頼を送り、依頼の宛先を置き換える。DM には Location の名前とパスが載るため、同じ組織の seiton のメンバーにだけ送れる
3. 転送した人に「依頼を転送しました」と送る

最初に依頼した人は、転送しても変わらない。

---

## 4. リスク通知フロー（廃止）

リスク評価をやめたため、通知もない（[ADR 014](../adr/014-retire-risk-engine.md)）。対応が必要なタスクを通知するときの宛先は、`docs/specs/spec-note.md` §5 の実効値で決める。

---

## 5. Interactivity ハンドラ一覧

Bolt.js の `action` / `view` ハンドラとして実装する。

| ハンドラ種別 | action_id / callback_id | 処理内容 |
| --- | --- | --- |
| ボタン | `enrichment_open_modal` | Enrichment モーダルを開く |
| ボタン | `enrichment_not_owner` | 転送する相手を選ぶモーダルを開く |
| ボタン | `input_request_decline` | 「わからない」と回答する |
| モーダル送信 | `enrichment_submit` | Enrichment データを web API に送信 |
| options（external_select） | `enrichment_note_select` | 入力値で `GET /api/internal/notes?q=` を呼び、ノート候補を返す |
| モーダル送信 | `reassign_owner_submit` | 依頼の転送 |

---

## 6. エンドポイント

| メソッド | パス | 概要 |
| --- | --- | --- |
| `POST` | `/slack/events` | Bolt.js のメインハンドラ（Events API + Interactivity の統合受付） |
| `GET` | `/health` | ヘルスチェック |

---

## 7. 期限の通知（scanner が送信）

期限が近い・過ぎた Credential を、1 日 1 回、チームと組織のチャンネルに送る。組織で有効にすれば、管理者にも DM で送る。slack-app ではなく scanner が送る（理由は [ADR 017](../adr/017-daily-deadline-notification.md)）。

| 項目 | 内容 |
| --- | --- |
| 起動 | Cloud Scheduler が毎日 9:00 JST に scanner の `POST /notify/daily` を呼ぶ |
| 宛先（チーム） | `team_slack_channels`。1 チームに 10 個まで。チーム画面で設定し、そのチームが管理する Credential を送る。管理チームは Credential 自身のもの、なければ active なノートのもの（ノートごとに違えば、それぞれのチームに送る） |
| 宛先（組織） | `organizations.slack_notification_channel_id`。Settings 画面の「組織」タブで admin が設定し、NULL なら送らない。通知チャンネルのあるチームが管理していない Credential を送る |
| 対象 | Task の `expired` / `rotation_due` / `expiring_soon` と同じ条件（`packages/db/src/services/credential-deadline-service.ts`） |
| 内容 | 種別ごとに期限の早い順で 10 件まで。残りは件数だけを載せる。対象が 0 件なら送らない |
| 環境変数 | `SLACK_BOT_TOKEN`（未設定なら何もしない）、`SEITON_WEB_URL`（未設定ならリンクを付けない） |
| 必要な権限 | `chat:write`。チャンネルの一覧に `channels:read`（公開）と `groups:read`（非公開）、参加に `channels:join`、本人が参加しているかの確認に `users:read.email` |
| チャンネルの一覧 | web が `conversations.list` で取得し、5 分間使い回す。更新の操作でも 30 秒以内は取り直さない（web にも `SLACK_BOT_TOKEN` が必要）。公開チャンネルはすべて、非公開チャンネルは App が参加しているものだけが出る。トークンや権限がなければ、チャンネル ID の入力に切り替える |
| チャンネルへの参加 | 保存時に `conversations.info` で確かめ、参加していなければ `conversations.join` で参加する。参加できなければ保存しない。非公開チャンネルには参加できないため、先に App を招待しておく |

- 1 つのチャンネルへの送信に失敗しても、ほかのチャンネルには送る。二重に届くのを防ぐため再試行はせず、失敗した件数をレスポンスとログに残す
- 名前に含まれる `<` `>` `&` は無効にし、メンションやリンクとして解釈されないようにする

### 管理者への DM

`organizations.deadline_dm_enabled` が true の組織で、チャンネルへの通知の後に送る。既定は false で、Settings 画面の「組織」タブで admin が切り替える。そう決めた理由は [ADR 037](../adr/037-deadline-dm-to-admins.md)。

| 項目 | 内容 |
| --- | --- |
| 宛先 | 在籍中のメンバーのうち、Credential の管理者と、active なノートの管理者。1 人に 1 通へまとめる |
| 月曜（日本時間） | 対象すべて。条件と件数の上限はチャンネルへの通知と同じ |
| ほかの曜日 | 期限が当日（日本時間の 0:00 から 24:00）のものだけ。9:00 の時点で過ぎたものも含む |
| Slack のユーザー | seiton のメールアドレスから `users.lookupByEmail` で引く。§2.2 と同じ条件で、ゲストなどには送らない |
| 必要な権限 | `chat:write`・`users:read`・`users:read.email` |

- 対象がなければ、Slack のユーザーも引かない
- 1 人への送信に失敗しても、ほかの人には送る。Slack の呼び出しの上限（HTTP 429）に達したときだけ、指示された時間（最長 60 秒）を待って 1 回やり直す
- 開始から 270 秒を過ぎたら、残りの人には送らずに終える。Cloud Scheduler が 300 秒で接続を切り、その後は処理が進まないため
- 件数はレスポンスの `directMessages`（`sent` / `empty` / `failed` / `noSlackAccount`）に載せる

### 通知先を変更できる人

| 操作 | admin | チームのメンバー | それ以外の member |
| --- | --- | --- | --- |
| 管理者への DM の切り替え | できる | できない | できない |
| 組織のチャンネルの変更 | できる | できない | できない |
| チームのチャンネルの追加・削除 | できる | できる | できない |
| 選べる公開チャンネル（社外と共有しているものを除く） | すべて | すべて | — |
| 選べる非公開チャンネル | App が参加しているもの | App と本人の両方が参加しているもの | — |
| 一覧を取得できないときの ID の入力 | できる | できない | — |

- ロールの権限 `team:manage_notifications` は全員が持ち、対象のチームに所属しているかをサービス層（`assertTeamNotificationsManageable`）で確かめる。理由は [ADR 018](../adr/018-team-notification-channels.md)
- 本人が参加している非公開チャンネルは、seiton のメールアドレスから `users.lookupByEmail` で Slack のユーザーを引き、`users.conversations` で確かめる
- 社外と共有しているチャンネル（`is_ext_shared`。承認待ちの `is_pending_ext_shared` を含む）は、選択肢に出さず、保存時にも拒否する。設定後に共有された場合は、送信時に確かめないため送り続け、画面に警告を出す
- いずれも API トークンからは変更できない
