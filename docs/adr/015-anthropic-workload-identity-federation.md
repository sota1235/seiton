# 015: Anthropic には Workload Identity Federation で接続する

- 状態: 提案
- 決定日: 2026-12-26
- 関連: [spec-anthropic-keyless.md](../specs/spec-anthropic-keyless.md)、[006](006-gcp-keyless-tenant-service-accounts.md)、[003](003-self-inventory-integration-credentials.md)

## 背景

Anthropic との連携では、Admin API キーを預かっている。このキーは組織のメンバーや API キーを操作でき、漏れたときの影響が大きい。Google Cloud の連携（006）と同じく、長く使えるキーを減らすための製品が、接続のためにキーを 1 本増やしている。

Anthropic は Workload Identity Federation（WIF）に対応している。外部の ID 基盤が発行した ID トークンを、短い時間だけ有効なトークンに交換でき、そのトークンで Admin API も呼べる。

## 決定

006 で作ったテナントごとのサービスアカウント（テナント SA）を、Anthropic への接続にも使う。

- 利用者は Claude Console で、自分の組織のテナント SA だけを受け入れるルールを作る
- scanner はテナント SA の ID トークンを取得し、Anthropic の短命トークンに交換してスキャンする
- seiton が保存するのは、ルールの ID などの秘密ではない値だけにする
- 認証情報に書かれたテナント SA が、その組織のものかをスキャンのたびに確かめる（006 と同じ）
- Admin API キーで接続する方式も残す。テナント SA を発行できない環境があるため

## 採用しなかった案

| 案 | 採用しなかった理由 |
|---|---|
| Admin API キーだけを使い続ける | 最も権限の強いキーを預かり続けることになる |
| scanner の実行サービスアカウントを、全テナントで共通して登録してもらう | 他社の組織 ID とルールの ID を登録するだけで、その会社の環境をスキャンできてしまう（confused deputy） |
| Anthropic 専用のサービスアカウントを、テナントごとにもう 1 つ作る | 権限は分けられるが、1 プロジェクトに置ける数（既定 100 個）を倍の速さで使う。どちらも scanner が借りるため、scanner が侵害されたときの影響は変わらない |
| seiton 自身が ID トークンの発行元（OIDC プロバイダ）になる | 署名鍵の管理と公開エンドポイントの運用が増える。鍵が漏れると全テナントに影響する |

## 影響

**良くなること**

- 預かる Admin API キーがなくなり、漏洩とローテーションの心配が減る
- 利用者は Claude Console でルールをアーカイブすれば、新しいトークンの発行を止められる
- Admin API キーでは取得できない、サービスアカウントと WIF のルールも読めるようになる

**受け入れる不利な点**

- 権限は狭くならない。Admin API を使うには全権限の `org:admin` が必要で、読み取り専用のスコープはない
- 1 つのテナント SA で、Google Cloud と Anthropic の両方に入れるようになる
- ルールは API では作れず、利用者の管理者が Claude Console で設定する必要がある
- テナント SA は両方の接続がなくなるまで無効化できず、切断時の判定が複雑になる
