import fs from 'node:fs'
import path from 'node:path'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import {
  E2E_ADMIN_USER,
  E2E_BASE_URL,
  E2E_DATABASE_URL,
  E2E_GCP_AGENTS_PROJECT_ID,
  E2E_GCP_TENANT_SERVICE_ACCOUNT,
  E2E_MEMBER_USER,
  E2E_ORG,
  E2E_PORT,
  STORAGE_STATE_PATH,
} from './env'
import { SESSION_COOKIE_NAME, encodeSessionToken, sessionStorageState } from './session'

/**
 * テスト用の組織とユーザーを DB に upsert する。
 * 認証は Google OAuth のみのため、E2E では OAuth フローを通さず
 * DB 上のユーザーに対応するセッション Cookie を直接発行してログイン状態を作る（session.ts）。
 *
 * テーブル定義は @seiton/db のスキーマを再利用し、スキーマ変更時に
 * typecheck で検知できるようにする。接続は @seiton/db のモジュールレベル
 * クライアントだと close できずプロセスが終了しなくなるため、自前で張って閉じる。
 */
async function seedTestData(): Promise<void> {
  // @seiton/db は import 時に DATABASE_URL を検証するため、読み込み前に設定する
  process.env['DATABASE_URL'] ??= E2E_DATABASE_URL
  const { organizations, users, gcpTenantServiceAccounts } = await import('@seiton/db')

  const client = postgres(E2E_DATABASE_URL, { max: 1 })
  const db = drizzle(client)
  try {
    await db
      .insert(organizations)
      .values({ id: E2E_ORG.id, name: E2E_ORG.name, domain: E2E_ORG.domain })
      .onConflictDoNothing()
    for (const user of [E2E_ADMIN_USER, E2E_MEMBER_USER]) {
      await db
        .insert(users)
        .values({
          id: user.id,
          organizationId: E2E_ORG.id,
          email: user.email,
          name: user.name,
          role: user.role,
        })
        // ロール変更テストが途中で失敗しても、次回実行時にベースラインへ戻す。
        // session.ts が発行するセッションは「有効・世代 0」を前提にするため、その状態にも戻す
        .onConflictDoUpdate({
          target: users.id,
          set: { role: user.role, deactivatedAt: null, sessionVersion: 0 },
        })
    }

    // キーレス連携のテナント SA 台帳。接続 API は「入力ではなくこの台帳から」
    // SA を解決するため、E2E で発行 API をモックするだけでは接続できない
    await db
      .insert(gcpTenantServiceAccounts)
      .values({
        id: 'e2e-gcp-sa-0000-0000-000000000001',
        organizationId: E2E_ORG.id,
        agentsProjectId: E2E_GCP_AGENTS_PROJECT_ID,
        accountId: E2E_GCP_TENANT_SERVICE_ACCOUNT.accountId,
        email: E2E_GCP_TENANT_SERVICE_ACCOUNT.email,
        status: 'active',
      })
      // 切断テストが SA を無効化するため、実行のたびに active へ戻す
      .onConflictDoUpdate({
        target: gcpTenantServiceAccounts.organizationId,
        set: { status: 'active', disabledAt: null },
      })
  } finally {
    await client.end()
  }
}

/**
 * E2E 管理者のセッション JWT を発行し、Playwright の storageState 形式で保存する。
 */
async function createAuthenticatedStorageState(): Promise<string> {
  const sessionToken = await encodeSessionToken({ ...E2E_ADMIN_USER, organizationId: E2E_ORG.id })

  fs.mkdirSync(path.dirname(STORAGE_STATE_PATH), { recursive: true })
  fs.writeFileSync(STORAGE_STATE_PATH, JSON.stringify(sessionStorageState(sessionToken), null, 2))

  return sessionToken
}

/**
 * ポート上に既にサーバーが稼働している場合（reuseExistingServer による再利用時）、
 * そのサーバーが E2E 用の AUTH_SECRET / DB を向いているかを検証する。
 * .env.local 等の異なる設定で手動起動されたサーバーを再利用すると、発行した
 * セッション Cookie が復号できず全認証テストが原因不明の /login リダイレクトで
 * 失敗するため、ここで分かりやすいエラーとして早期に落とす。
 */
async function assertReusedServerMatchesE2EConfig(sessionToken: string): Promise<void> {
  try {
    const health = await fetch(`${E2E_BASE_URL}/api/health`, {
      signal: AbortSignal.timeout(2_000),
    })
    if (!health.ok) return
  } catch {
    // サーバー未起動 = このあと Playwright が正しい env で起動するので検証不要
    return
  }

  const res = await fetch(`${E2E_BASE_URL}/api/tasks`, {
    headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
    redirect: 'manual',
  })
  if (res.status !== 200) {
    throw new Error(
      `ポート ${E2E_PORT} で稼働中のサーバーは E2E の設定（AUTH_SECRET / DATABASE_URL）と一致していません` +
        `（認証済みの /api/tasks が ${res.status} を返しました）。` +
        'そのサーバーを停止してから pnpm test:e2e を再実行してください。',
    )
  }
}

export default async function globalSetup(): Promise<void> {
  await seedTestData()
  const sessionToken = await createAuthenticatedStorageState()
  await assertReusedServerMatchesE2EConfig(sessionToken)
}
