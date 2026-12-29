import type { DefaultSession } from 'next-auth'
import type { UserRole } from '@seiton/shared'

declare module 'next-auth' {
  interface Session {
    user: DefaultSession['user'] & {
      id: string
      organizationId: string
      role: UserRole
    }
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    userId?: string
    organizationId?: string
    role?: UserRole
    /** ログインした時刻（UNIX 秒）。セッションの期限をここから数える（src/lib/session-token.ts） */
    signedInAt?: number
  }
}
