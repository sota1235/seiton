import type { DefaultSession } from 'next-auth'
import type { UserRole } from '@seiton/shared'

declare module 'next-auth' {
  interface Session {
    user: DefaultSession['user'] & {
      id: string
      organizationId: string
      role: UserRole
    }
    /**
     * セッションを DB と照らし合わせられなかった場合にだけ入る（src/lib/session-token.ts）。
     * このとき user.id / user.organizationId は空で、サインイン済みとして扱ってはならない
     */
    error?: 'SessionCheckUnavailable'
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    userId?: string
    organizationId?: string
    role?: UserRole
    /** サインイン時点の users.session_version。DB の値と一致しないセッションは無効 */
    sessionVersion?: number
    /** サインインした時刻（UNIX 秒）。有効期間の起点 */
    signedInAt?: number
    /** 直前の読み取りで、DB と照らし合わせられなかった（次に読むときに外して確認し直す） */
    sessionCheckFailed?: boolean
  }
}
