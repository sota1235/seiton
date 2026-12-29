/**
 * インテグレーションの入力の上限。
 *
 * クライアントコンポーネント（入力欄の maxLength）とサーバー（Zod スキーマ）の両方から使うため、
 * 他のモジュールに依存させないこと。サーバー向けの integration-schemas.ts は node:crypto を使う
 * 検証ヘルパーを読み込んでおり、クライアントからそちらを import すると、定数 1 つのために
 * crypto の代替実装（約 430 KB）がブラウザへ配信される。代替実装は読み込み時に eval を試すため、
 * Content-Security-Policy の違反としても報告される（src/lib/client-bundle.test.ts が検査する）
 */

/** integrations.display_name のカラム長と一致させること */
export const INTEGRATION_DISPLAY_NAME_MAX = 200
