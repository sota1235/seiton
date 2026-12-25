import NextAuth from 'next-auth'
import Google from 'next-auth/providers/google'
import { SESSION_MAX_AGE_SECONDS, sessionCallback, sessionTokenCallback } from './session-token'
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
  session: {
    strategy: 'jwt',
    // Cookie と JWT の期限。サインインからの経過時間による失効は session-token.ts が判定する
    maxAge: SESSION_MAX_AGE_SECONDS,
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      return handleSignIn({
        user,
        account,
        profile: profile as GoogleProfileFields | undefined,
      })
    },
    // セッションを読むたびに DB のユーザーと照らし合わせる（無効化・期限切れなら破棄する）
    jwt: ({ token, user }) => sessionTokenCallback({ token, user }),
    session: ({ session, token }) => sessionCallback({ session, token }),
  },
})
