# 017: 期限の通知は scanner から 1 日 1 回まとめて送り、送った記録は残さない

- 状態: 採用（宛先を [018](018-team-notification-channels.md) で変更）
- 決定日: 2026-12-27
- 関連: [spec-slack-app.md](../specs/spec-slack-app.md) §7、[009](009-on-demand-scan-drain.md)、[014](014-retire-risk-engine.md)

## 背景

期限が近い・過ぎた Credential は Task 画面に出るが、画面を開かないと気づけない。Slack に送るには、何が 1 日 1 回送る処理を動かすか、宛先をどう決めるか、同じ Credential を何度も通知してよいかを決める必要があった。

## 決定

- scanner に `POST /notify/daily` を足し、Cloud Scheduler から 1 日 1 回呼ぶ
- 宛先は組織で 1 つのチャンネルにし、`organizations.slack_notification_channel_id` に持つ
- 対象は Task 画面と同じ条件で、送るたびに導出する。送った記録は残さず、対応が済むまで毎日 1 通にまとめて送る

## 採用しなかった案

| 案 | 採用しなかった理由 |
|---|---|
| web の Internal API から送る | staging の web は IAP の内側にあり、Cloud Scheduler から呼ぶには認証の経路を増やす必要がある。scanner には、すでに呼び出しの仕組みがある |
| slack-app から送る | slack-app は DB に接続しない。対象を取るために web の Internal API を増やすことになる |
| Credential ごとに、期限の 30 日前・7 日前のように送る | 送った記録のテーブルと、期限が変わったときの整理が要る。[014](014-retire-risk-engine.md) で避けた「保存した結果と実態をそろえる処理」が戻ってしまう |
| 担当者に DM を送る | seiton のユーザーと Slack のユーザーを対応付ける処理がまだない |

## 影響

**良くなること**

- 新しいテーブルも、送った状態の管理も要らない
- 画面と通知で対象が食い違わない

**受け入れる不利な点**

- 対応が済むまで、同じ Credential が毎日載る
- scanner が Slack のトークンを持つ
- 送信に失敗した日の分は送り直さない。翌日の通知に同じ内容が載る
- Slack のトークンは環境に 1 つのため、複数の組織が同じ Slack ワークスペースを使う前提になる
