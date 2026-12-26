# 002: サービス定義を Credential と Location で共有する

- 状態: 採用
- 決定日: 2026-08-13
- 関連: [spec-unified-service.md](../specs/spec-unified-service.md)、[spec-credential-service-keytype.md](../specs/spec-credential-service-keytype.md)、[spec-location-service-type.md](../specs/spec-location-service-type.md)

## 背景

GitHub や AWS などの「サービス」は、Credential 用（`credential_services`）と Location 用（`location_services`）で別々に定義していた。

同じサービスが両方の役割を持つことは多い。ある SaaS の API キーを管理しながら、その SaaS の設定画面に別のサービスのキーを置く、といった場合である。この構造では同じサービスを 2 回登録することになり、名前の揺れと管理の重複が起きる。

## 決定

サービスを 1 つのエンティティ（`services` / `service_presets`）に統合する。1 つのサービスが、Credential 用の「キータイプ」と Location 用の「ロケーションタイプ」の両方を持てる。

キータイプとロケーションタイプは役割が違うため、統合しない。

## 採用しなかった案

| 案 | 採用しなかった理由 |
|---|---|
| 定義を分けたままにする | 二重登録と名前の揺れがなくならない |
| キータイプとロケーションタイプも統合する | 「何のキーか」と「どこにあるか」は別の概念で、選択肢も重ならない |

## 影響

**良くなること**

- サービスの登録・有効化・名前の変更が 1 回で済む

**受け入れる不利な点**

- テーブル名を変えるマイグレーションが必要になる。古いコードと互換性がないため、web・scanner・slack-app を同時にデプロイする必要がある
- 統合するときに有効・無効が食い違う場合は、有効に倒す。参照中のサービスが使えなくなるのを避けるため、使っていないサービスが有効になることがある
