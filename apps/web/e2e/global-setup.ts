import fs from 'node:fs'
import path from 'node:path'
import { encode } from 'next-auth/jwt'
import postgres from 'postgres'
import {
  E2E_ADMIN_USER,
  E2E_AUTH_SECRET,
  E2E_DATABASE_URL,
  E2E_ORG,
  STORAGE_STATE_PATH,
} from './env'

// Auth.js v5 の開発環境（http）でのセッション Cookie 名。encode の salt にも同じ値を使う
const SESSION_COOKIE_NAME = 'authjs.session-token'
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24

/**
 * テスト用の組織とユーザーを DB に upsert する。
 * 認証は Google OAuth のみのため、E2E では OAuth フローを通さず
 * DB 上のユーザーに対応するセッション Cookie を直接発行してログイン状態を作る。
 */
async function seedTestData(): Promise<void> {
  const sql = postgres(E2E_DATABASE_URL, { max: 1 })
  try {
    await sql`
      INSERT INTO organizations (id, name, domain)
      VALUES (${E2E_ORG.id}, ${E2E_ORG.name}, ${E2E_ORG.domain})
      ON CONFLICT (id) DO NOTHING
    `
    await sql`
      INSERT INTO users (id, organization_id, email, name, role)
      VALUES (
        ${E2E_ADMIN_USER.id},
        ${E2E_ORG.id},
        ${E2E_ADMIN_USER.email},
        ${E2E_ADMIN_USER.name},
        ${E2E_ADMIN_USER.role}
      )
      ON CONFLICT (id) DO UPDATE SET role = ${E2E_ADMIN_USER.role}
    `
  } finally {
    await sql.end()
  }
}

/**
 * next-auth の encode でセッション JWT を発行し、
 * Playwright の storageState 形式で保存する。
 * アプリ本体と同じ next-auth パッケージを使うため、エンコード方式のズレが起きない。
 */
async function createAuthenticatedStorageState(): Promise<void> {
  const sessionToken = await encode({
    token: {
      sub: E2E_ADMIN_USER.id,
      name: E2E_ADMIN_USER.name,
      email: E2E_ADMIN_USER.email,
      // session callback（src/lib/auth.ts）が参照するカスタムクレーム
      userId: E2E_ADMIN_USER.id,
      organizationId: E2E_ORG.id,
      role: E2E_ADMIN_USER.role,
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

  fs.mkdirSync(path.dirname(STORAGE_STATE_PATH), { recursive: true })
  fs.writeFileSync(STORAGE_STATE_PATH, JSON.stringify(storageState, null, 2))
}

export default async function globalSetup(): Promise<void> {
  await seedTestData()
  await createAuthenticatedStorageState()
}
