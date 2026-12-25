import { encode } from 'next-auth/jwt'
import type { UserRole } from '@seiton/shared'
import { E2E_AUTH_SECRET } from './env'

/**
 * E2E 用のセッション発行。
 * 認証は Google OAuth のみのため、E2E では OAuth フローを通さず、DB 上のユーザーに対応する
 * セッション Cookie を直接発行してログイン状態を作る。
 * アプリ本体と同じ next-auth パッケージの encode を使うため、エンコード方式のズレが起きない。
 */

// Auth.js v5 の開発環境（http）でのセッション Cookie 名。encode の salt にも同じ値を使う
export const SESSION_COOKIE_NAME = 'authjs.session-token'
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24

export type SessionUser = {
  id: string
  name: string
  email: string
  role: UserRole
  organizationId: string
}

/** セッション JWT を発行する */
export async function encodeSessionToken(user: SessionUser): Promise<string> {
  return encode({
    token: {
      sub: user.id,
      name: user.name,
      email: user.email,
      // session callback（src/lib/auth.ts）が参照するカスタムクレーム
      userId: user.id,
      organizationId: user.organizationId,
      role: user.role,
    },
    secret: E2E_AUTH_SECRET,
    salt: SESSION_COOKIE_NAME,
    maxAge: SESSION_MAX_AGE_SECONDS,
  })
}

/** セッション Cookie を持つ Playwright の storageState を組み立てる */
export function sessionStorageState(sessionToken: string) {
  return {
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
}

/** そのユーザーとしてログイン済みの storageState を返す（ユーザーは DB に存在している必要がある） */
export async function storageStateFor(user: SessionUser) {
  return sessionStorageState(await encodeSessionToken(user))
}
