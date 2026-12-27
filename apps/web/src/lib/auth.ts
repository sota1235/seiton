import NextAuth, { type Session } from 'next-auth'
import Google from 'next-auth/providers/google'
import { and, eq, isNull } from 'drizzle-orm'
import { db, users } from '@seiton/db'
import { demoSession, isDemoMode } from './demo-mode'
import { isSessionUserActive } from './session-token'
import { handleSignIn, type GoogleProfileFields } from './sign-in-callback'

const nextAuth = NextAuth({
  secret: process.env['AUTH_SECRET'] ?? process.env['NEXTAUTH_SECRET'],
  providers: [
    Google({
      clientId: process.env['GOOGLE_CLIENT_ID']!,
      clientSecret: process.env['GOOGLE_CLIENT_SECRET']!,
    }),
  ],
  pages: {
    signIn: '/login',
    // 拒否した理由はログイン画面に出す（?error=...）
    error: '/login',
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      return handleSignIn({
        user,
        account,
        profile: profile as GoogleProfileFields | undefined,
      })
    },
    async jwt({ token, user }) {
      // user is only populated on first sign-in
      if (user?.email) {
        const dbUser = await db.query.users.findFirst({
          where: and(eq(users.email, user.email), isNull(users.removedAt)),
        })
        if (dbUser) {
          token.userId = dbUser.id
          token.organizationId = dbUser.organizationId
          token.role = dbUser.role
        }
        return token
      }
      // null を返すとログアウトした扱いになり、画面と API のどちらも通らない
      if (token.userId && !(await isSessionUserActive(token.userId as string))) return null
      return token
    },
    async session({ session, token }) {
      session.user.id = (token.userId as string) ?? ''
      session.user.organizationId = (token.organizationId as string) ?? ''
      session.user.role = (token.role as typeof session.user.role) ?? 'member'
      return session
    },
  },
})

export const { handlers, signIn, signOut } = nextAuth

/** proxy.ts でリクエストを包むのに使う。画面と API では、デモモードにも対応した `auth()` を使う */
export const withSession = nextAuth.auth

/** 現在のセッション。デモモードでは、誰が開いてもデモユーザーのセッションになる */
export async function auth(): Promise<Session | null> {
  return isDemoMode() ? demoSession() : nextAuth.auth()
}
