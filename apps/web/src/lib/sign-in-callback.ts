import { resolveSignIn } from '@seiton/db'

/**
 * Google OAuth の profile のうち、サインイン判定に使うフィールド。
 * next-auth の Profile 型は provider 非依存で email_verified を持たないため、
 * 必要な部分だけを明示的に型付けする。
 */
export type GoogleProfileFields = {
  email_verified?: boolean
}

export type SignInCallbackArgs = {
  user: { email?: string | null; name?: string | null }
  account?: { provider?: string } | null
  profile?: GoogleProfileFields
}

/** 入れる組織がない人に、理由を出すログイン画面の URL */
export const NO_ORGANIZATION_URL = '/login?error=NoOrganization'

/**
 * 新しい組織を作れる人か。デプロイ時に環境変数 SEITON_ORG_CREATORS へ、
 * メールアドレスをカンマ区切りで指定する。未設定なら誰も作れない
 */
export function isOrganizationCreator(email: string): boolean {
  const creators = (process.env['SEITON_ORG_CREATORS'] ?? '').split(',').map((value) => value.trim().toLowerCase())
  return creators.includes(email.toLowerCase())
}

/**
 * サインイン時のコールバック。true で許可、false か URL で拒否する。
 *
 * どの組織に入るかをメールアドレスで決めるため、所有が検証されていることが前提になる。
 * Google が email_verified: true を返さないアカウントは受け入れない。
 */
export async function handleSignIn({ user, account, profile }: SignInCallbackArgs): Promise<boolean | string> {
  if (account?.provider !== 'google' || !user.email) return false
  if (profile?.email_verified !== true) return false

  try {
    const resolution = await resolveSignIn({
      email: user.email,
      name: user.name ?? null,
      canCreateOrganization: isOrganizationCreator(user.email),
    })
    return resolution === 'not_allowed' ? NO_ORGANIZATION_URL : true
  } catch (err) {
    console.error('[sign-in]', err)
    return false
  }
}
