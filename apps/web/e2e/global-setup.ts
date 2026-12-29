import fs from 'node:fs'
import path from 'node:path'
import { drizzle } from 'drizzle-orm/postgres-js'
import { encode } from 'next-auth/jwt'
import postgres from 'postgres'
import {
  E2E_ADMIN_USER,
  E2E_AUTH_SECRET,
  E2E_BASE_URL,
  E2E_DATABASE_URL,
  E2E_GCP_AGENTS_PROJECT_ID,
  E2E_GCP_TENANT_SERVICE_ACCOUNT,
  E2E_LOGIN_MEMBER_USER,
  E2E_MEMBER_USER,
  E2E_ORG,
  E2E_PORT,
  MEMBER_STORAGE_STATE_PATH,
  STORAGE_STATE_PATH,
  type E2EUser,
} from './env'

// Auth.js v5 の開発環境（http）でのセッション Cookie 名。encode の salt にも同じ値を使う
export const SESSION_COOKIE_NAME = 'authjs.session-token'
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24

/**
 * テスト用の組織とユーザーを DB に upsert する。
 * 認証は Google OAuth のみのため、E2E では OAuth フローを通さず
 * DB 上のユーザーに対応するセッション Cookie を直接発行してログイン状態を作る。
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
      .values({ id: E2E_ORG.id, name: E2E_ORG.name })
      .onConflictDoNothing()
    for (const user of [E2E_ADMIN_USER, E2E_MEMBER_USER, E2E_LOGIN_MEMBER_USER]) {
      await db
        .insert(users)
        .values({
          id: user.id,
          organizationId: E2E_ORG.id,
          email: user.email,
          name: user.name,
          role: user.role,
        })
        // ロール変更テストが途中で失敗しても、次回実行時にベースラインへ戻す
        .onConflictDoUpdate({ target: users.id, set: { role: user.role } })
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
        uniqueId: E2E_GCP_TENANT_SERVICE_ACCOUNT.uniqueId,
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
 * next-auth の encode でセッション JWT を発行し、
 * Playwright の storageState 形式で保存する。
 * アプリ本体と同じ next-auth パッケージを使うため、エンコード方式のズレが起きない。
 *
 * `signedInAt` はログインした時刻（UNIX 秒）で、既定は現在。期限切れのセッションを再現するときに渡す。
 * null を渡すと、時刻を持たないセッション（期限の仕組みを入れる前に発行したもの）になる
 */
export async function createAuthenticatedStorageState(
  user: E2EUser,
  storageStatePath: string,
  { signedInAt = Math.floor(Date.now() / 1000) }: { signedInAt?: number | null } = {},
): Promise<string> {
  const sessionToken = await encode({
    token: {
      sub: user.id,
      name: user.name,
      email: user.email,
      // session callback（src/lib/auth.ts）が参照するカスタムクレーム
      userId: user.id,
      organizationId: E2E_ORG.id,
      role: user.role,
      ...(signedInAt === null ? {} : { signedInAt }),
    },
    secret: E2E_AUTH_SECRET,
    salt: SESSION_COOKIE_NAME,
    maxAge: SESSION_MAX_AGE_SECONDS,
  })

  const storageState = {
    cookies: [
      {
        name: SESSION_COOKIE_NAME,
        value: sessionToken,
        domain: 'localhost',
        path: '/',
        expires: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
        httpOnly: true,
        secure: false,
        sameSite: 'Lax' as const,
      },
    ],
    origins: [],
  }

  fs.mkdirSync(path.dirname(storageStatePath), { recursive: true })
  fs.writeFileSync(storageStatePath, JSON.stringify(storageState, null, 2))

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
  const sessionToken = await createAuthenticatedStorageState(E2E_ADMIN_USER, STORAGE_STATE_PATH)
  await createAuthenticatedStorageState(E2E_LOGIN_MEMBER_USER, MEMBER_STORAGE_STATE_PATH)
  await assertReusedServerMatchesE2EConfig(sessionToken)
}
