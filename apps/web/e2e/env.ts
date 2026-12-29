import path from 'node:path'
import type { UserRole } from '@seiton/shared'

export type E2EUser = {
  id: string
  email: string
  name: string
  role: UserRole
}

/**
 * E2E テストの共有設定。
 * playwright.config.ts（web サーバー起動）と global-setup.ts（DB シード・セッション発行）の
 * 双方から参照し、値の不一致を防ぐ。
 */

export const E2E_PORT = Number(process.env['E2E_PORT'] ?? 3100)
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`

// E2E_* が未設定なら通常の接続用環境変数にフォールバックし、
// CI 等でマイグレーションと E2E が別々の接続先を向く事故を防ぐ
export const E2E_DATABASE_URL =
  process.env['E2E_DATABASE_URL'] ??
  process.env['DATABASE_URL'] ??
  'postgresql://postgres:postgres@127.0.0.1:5432/seiton_dev'

// インテグレーション作成テストで使用（認証情報の保存先とその暗号化キー）
export const E2E_CREDENTIALS_DB_URL =
  process.env['E2E_CREDENTIALS_DB_URL'] ??
  process.env['CREDENTIALS_DB_URL'] ??
  'postgresql://postgres:postgres@127.0.0.1:5432/seiton_credentials'

// E2E 専用のダミーキー（base64 エンコードされた 32 バイト）。実環境の値とは無関係
export const E2E_CREDENTIAL_ENCRYPTION_KEY =
  process.env['E2E_CREDENTIAL_ENCRYPTION_KEY'] ?? 'ZWVlZWVlZWVlZWVlZWVlZWVlZWVlZWVlZWVlZWVlZWU='

// E2E 専用のダミーシークレット。実環境の値とは無関係（Auth.js は 32 文字以上を要求する）
export const E2E_AUTH_SECRET =
  process.env['E2E_AUTH_SECRET'] ?? 'e2e-only-auth-secret-0000000000000000'

// E2E 専用のダミーシークレット（slack-app → web の Internal API 用。32 文字以上が必要）
export const E2E_INTERNAL_API_SECRET = 'e2e-only-internal-secret-000000000000000'

// 認証済みブラウザ状態（セッション Cookie）の保存先。global-setup が生成する
export const STORAGE_STATE_PATH = path.join(__dirname, '.auth', 'admin.json')
// member の権限を検証するテストが test.use({ storageState }) や newContext で使う
export const MEMBER_STORAGE_STATE_PATH = path.join(__dirname, '.auth', 'member.json')

// global-setup が DB に upsert するテスト用の組織・ユーザー（id は varchar(36) 以内の固定値）
export const E2E_ORG = {
  id: 'e2e-org-0000-0000-0000-000000000001',
  name: 'E2E Test Organization',
} as const

/**
 * キーレス連携（impersonation）の E2E で使うエージェントプロジェクトとテナント SA。
 *
 * SA の発行は GCP の IAM API を呼ぶため、E2E ではブラウザ側で発行 API を
 * page.route() モックし、サーバ側は global-setup が投入する台帳の行を引く。
 * モックが返すメールアドレスと台帳の値を一致させる必要があるため定数で共有する
 */
export const E2E_GCP_AGENTS_PROJECT_ID = 'seiton-agents-e2e'
export const E2E_GCP_TENANT_SERVICE_ACCOUNT = {
  accountId: 'tenant-e2e0000000000000000',
  email: `tenant-e2e0000000000000000@${E2E_GCP_AGENTS_PROJECT_ID}.iam.gserviceaccount.com`,
  uniqueId: '101308040572104320377',
} as const

export const E2E_ADMIN_USER = {
  id: 'e2e-user-0000-0000-0000-00000000001',
  email: 'e2e-admin@e2e.example.com',
  name: 'E2E Admin',
  role: 'admin',
} as const satisfies E2EUser

// ロール変更・メンバー追加・管理者追加のテスト対象となる 2 人目のユーザー。
// global-setup が毎回 role を member に戻すため、ロール変更テストが失敗しても次回実行に影響しない
export const E2E_MEMBER_USER = {
  id: 'e2e-user-0000-0000-0000-00000000002',
  email: 'e2e-member@e2e.example.com',
  name: 'E2E Member',
  role: 'member',
} as const satisfies E2EUser

/** member としてログインするユーザー。ロールを変えるテストの影響を受けないよう E2E_MEMBER_USER と分ける */
export const E2E_LOGIN_MEMBER_USER = {
  id: 'e2e-user-0000-0000-0000-00000000003',
  email: 'e2e-login@e2e.example.com',
  name: 'E2E Login User',
  role: 'member',
} as const satisfies E2EUser

/** CLI が Cloud IAP を通過するためのサービスアカウント（承認時に CLI へ渡されることの検証用。実在しない） */
export const E2E_CLI_IAP_SERVICE_ACCOUNT = 'seiton-cli-iap@e2e-example.iam.gserviceaccount.com'
