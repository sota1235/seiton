/**
 * インテグレーション認証情報のセルフインベントリ（自動管理）で使う定数
 * （spec-integration-credential-self-management.md）。
 *
 * システムノートの本文・タイトルの初期値はここを単一のソースとする
 * （note-template-default.ts と同じ考え方）。
 */

/** システムノートの機械可読キー（notes.system_key）。組織ごとに 1 つ */
export const MANAGED_NOTE_SYSTEM_KEY = 'integration_credentials'

/** システムノートのタイトル初期値（ユーザーが変更可能。同一性は system_key で判定する） */
export const MANAGED_NOTE_DEFAULT_TITLE = 'seiton インテグレーション認証情報'

/** システムノートの説明初期値 */
export const MANAGED_NOTE_DEFAULT_DESCRIPTION =
  'インテグレーション接続時に seiton へ預けた認証情報の一覧（自動管理）'

/** システムノートの本文初期値 */
export const MANAGED_NOTE_DEFAULT_BODY = `## このノートについて

インテグレーション接続時に seiton へ預けた認証情報（サービスアカウントキー等）を自動で束ねるノートです。メンバーの Credential はインテグレーション接続中は seiton が自動管理しており、このノートから除外したり削除したりすることはできません。

## 運用

- **ローテーション**: インテグレーション管理画面（/integrations）から認証情報を上書きすると、新しいキーの Credential が自動で登録されます。旧キーの Credential は自動管理から外れて残るので、連携先サービス側でキーを失効させてから削除してください
- **切断**: インテグレーションを切断すると Location（seiton への格納）は解消されますが、Credential は棚卸し対象として残ります。連携先サービス側のキーの失効を忘れずに行ってください

このノートのタイトル・メモ・管理者は自由に編集できます。`

/** 管理 Credential の機密性の初期値。閲覧専用でも組織横断のメタデータにアクセスできるため high */
export const MANAGED_CREDENTIAL_DEFAULT_SENSITIVITY = 'high' as const

/** 管理 Credential のローテーション周期の初期値（日）。ベースラインポリシーの 90 日ルールと整合させる */
export const MANAGED_CREDENTIAL_DEFAULT_ROTATION_PERIOD_DAYS = 90

/** 管理 Location のメモ欄に入れる説明文 */
export const MANAGED_LOCATION_NOTE =
  'インテグレーション接続時に自動登録されました。切断すると自動的に解消されます。'
