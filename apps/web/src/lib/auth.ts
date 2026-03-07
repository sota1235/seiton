import NextAuth from 'next-auth'
import Google from 'next-auth/providers/google'
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import { db, organizations, users } from '@seiton/db'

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
    async signIn({ user, account }) {
      if (account?.provider !== 'google' || !user.email) return false

      const domain = user.email.split('@')[1]
      if (!domain) return false

      try {
        await db.transaction(async (tx) => {
          // Upsert organization by Google domain
          let org = await tx.query.organizations.findFirst({
            where: eq(organizations.domain, domain),
          })

          let isNewOrg = false
          if (!org) {
            const [inserted] = await tx
              .insert(organizations)
              .values({ id: createId(), name: domain, domain })
              .returning()
            if (!inserted) throw new Error('Failed to create organization')
            org = inserted
            isNewOrg = true
          }

          // Upsert user
          const existing = await tx.query.users.findFirst({
            where: eq(users.email, user.email!),
          })

          if (!existing) {
            await tx.insert(users).values({
              id: createId(),
              organizationId: org.id,
              email: user.email!,
              name: user.name ?? user.email!,
              role: isNewOrg ? 'admin' : 'member',
            })
          }
        })
      } catch {
        return false
      }

      return true
    },
    async jwt({ token, user }) {
      if (user?.email) {
        // 初回サインイン時: メールアドレスでDBからユーザー情報を取得
        const dbUser = await db.query.users.findFirst({
          where: eq(users.email, user.email),
        })
        if (dbUser) {
          token.userId = dbUser.id
          token.organizationId = dbUser.organizationId
          token.role = dbUser.role
        }
      } else if (token.userId) {
        // トークン更新時: DBから最新のロールを反映
        const dbUser = await db.query.users.findFirst({
          where: eq(users.id, token.userId as string),
        })
        if (dbUser) {
          token.role = dbUser.role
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
