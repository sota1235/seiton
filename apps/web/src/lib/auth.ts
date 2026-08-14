import NextAuth from 'next-auth'
import Google from 'next-auth/providers/google'
import { eq } from 'drizzle-orm'
import type { UserRole } from '@seiton/shared'
import { db, users } from '@seiton/db'
import { handleSignIn, type GoogleProfileFields } from './sign-in-callback'

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env['AUTH_SECRET'] ?? process.env['NEXTAUTH_SECRET'],
  providers: [
    Google({
      clientId: process.env['GOOGLE_CLIENT_ID']!,
      clientSecret: process.env['GOOGLE_CLIENT_SECRET']!,
    }),
  ],
  pages: {
    signIn: '/login',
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
          where: eq(users.email, user.email),
        })
        if (dbUser) {
          token.userId = dbUser.id
          token.organizationId = dbUser.organizationId
          token.role = dbUser.role as UserRole
        }
      }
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

export async function requireAuth() {
  const session = await auth()
  return session
}
